import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { 
  Target, Calendar, Plus, Save, Loader2, AlertCircle, 
  CheckCircle2, TrendingUp, TrendingDown, BookOpen, Layers, 
  Edit2, Trash2, Search, Filter, FileSpreadsheet, Sparkles 
} from 'lucide-react';
import { employeeAPI, bhlTargetAPI } from '../../services/api';
import { getJakartaTodayString } from '../../utils/dateUtils';

export default function BhlTargetWorkTab() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [subTab, setSubTab] = useState('DAILY'); // 'DAILY' | 'LEDGER' | 'RATES'
  
  // Date & Filter states
  const [selectedDate, setSelectedDate] = useState(getJakartaTodayString());
  const [selectedMonth, setSelectedMonth] = useState(getJakartaTodayString().slice(0, 7));
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');

  // Daily entries state: { [empId]: { jobRateId, targetUnits, actualUnits, notes } }
  const [dailyInputs, setDailyInputs] = useState({});
  const [selectedHistoryEmp, setSelectedHistoryEmp] = useState(null);

  // Rate Modal State
  const [isRateModalOpen, setIsRateModalOpen] = useState(false);
  const [editingRate, setEditingRate] = useState(null);
  const [rateForm, setRateForm] = useState({
    jobCode: '', jobName: '', unit: 'PCS', defaultTarget: 1000, targetWage: 50000, description: ''
  });

  // Queries
  const { data: employeesData, isLoading: empLoading } = useQuery({
    queryKey: ['employees-for-bhl'],
    queryFn: () => employeeAPI.getAll({ limit: 1000, status: 'ACTIVE', light: true, onlyBhl: true }),
  });

  const { data: jobRatesData, isLoading: ratesLoading } = useQuery({
    queryKey: ['bhl-job-rates'],
    queryFn: bhlTargetAPI.getRates,
  });
  const jobRates = jobRatesData?.data || [];

  const { data: dailyTargetsData, isLoading: dailyLoading } = useQuery({
    queryKey: ['bhl-daily-targets', selectedDate],
    queryFn: () => bhlTargetAPI.getDaily(selectedDate),
    enabled: subTab === 'DAILY',
  });

  const { data: ledgerData, isLoading: ledgerLoading } = useQuery({
    queryKey: ['bhl-target-ledger', selectedMonth],
    queryFn: () => bhlTargetAPI.getLedger(selectedMonth),
    enabled: subTab === 'LEDGER',
  });
  const ledgerList = ledgerData?.data || [];

  // Filter BHL Target Employees (sertakan salaryCategory HARIAN juga)
  const allBhl = (employeesData?.data || []).filter(e => {
    const bhlTokens = ['HARIAN', 'Harian', 'BHL', 'DAILY', 'harian', 'bhl', 'daily'];
    return bhlTokens.includes(e.employmentStatus) || bhlTokens.includes(e.salaryCategory) || bhlTokens.includes(e.salary?.employmentType);
  });

  // Hanya tampilkan pekerja bertipe TARGET (atau yang belum diset skemanya), jangan bocorkan pekerja FLAT
  const targetEmployees = allBhl.filter(e => {
    const bhlType = e.salary?.bhlType;
    return bhlType === 'TARGET' || !bhlType || bhlType === 'ALL';
  });

  const filteredEmployees = targetEmployees.filter(e => {
    if (deptFilter && (e.department?.name !== deptFilter && e.dept !== deptFilter)) return false;
    if (search) {
      const lower = search.toLowerCase();
      if (!e.name.toLowerCase().includes(lower) && !e.employeeCode.toLowerCase().includes(lower)) return false;
    }
    return true;
  });

  // Pre-fill daily inputs when data loads
  useEffect(() => {
    const defaultJobId = jobRates[0]?.id || '';
    const initial = {};

    filteredEmployees.forEach(emp => {
      const assignedJobId = emp.salary?.bhlJobRateId || defaultJobId;
      const job = jobRates.find(j => j.id === assignedJobId) || jobRates[0];

      initial[emp.dbId] = {
        jobRateId: assignedJobId,
        targetUnits: job?.defaultTarget || 1000,
        actualUnits: '',
        notes: ''
      };
    });

    if (dailyTargetsData?.data && dailyTargetsData.data.length > 0) {
      dailyTargetsData.data.forEach(r => {
        initial[r.employeeId] = {
          jobRateId: r.jobRateId,
          targetUnits: r.targetUnits,
          actualUnits: r.actualUnits,
          notes: r.notes || ''
        };
      });
    }

    setDailyInputs(initial);
  }, [dailyTargetsData, employeesData, jobRates, selectedDate]);

  // Mutations
  const saveDailyMutation = useMutation({
    mutationFn: (payload) => bhlTargetAPI.bulkSaveDaily(payload),
    onSuccess: (res) => {
      alert(res.message);
      queryClient.invalidateQueries(['bhl-daily-targets', selectedDate]);
      queryClient.invalidateQueries(['bhl-target-ledger']);
    },
    onError: (err) => alert('Gagal menyimpan hasil target: ' + err.message)
  });

  const upsertRateMutation = useMutation({
    mutationFn: (payload) => bhlTargetAPI.upsertRate(payload),
    onSuccess: (res) => {
      alert(res.message);
      queryClient.invalidateQueries(['bhl-job-rates']);
      setIsRateModalOpen(false);
      setEditingRate(null);
    },
    onError: (err) => alert('Gagal menyimpan tarif: ' + err.message)
  });

  const deleteRateMutation = useMutation({
    mutationFn: (id) => bhlTargetAPI.deleteRate(id),
    onSuccess: () => queryClient.invalidateQueries(['bhl-job-rates']),
    onError: (err) => alert('Gagal menghapus tarif: ' + err.message)
  });

  const handleDailyChange = (empId, field, value) => {
    setDailyInputs(prev => ({
      ...prev,
      [empId]: {
        ...prev[empId],
        [field]: value
      }
    }));
  };

  const handleSaveAllDaily = () => {
    const records = [];
    Object.keys(dailyInputs).forEach(empId => {
      const data = dailyInputs[empId];
      if (data && data.jobRateId && data.actualUnits !== '' && data.actualUnits !== null) {
        records.push({
          employeeId: Number(empId),
          jobRateId: Number(data.jobRateId),
          targetUnits: Number(data.targetUnits || 1000),
          actualUnits: Number(data.actualUnits || 0),
          notes: data.notes || ''
        });
      }
    });

    if (records.length === 0) {
      return alert('Belum ada data unit aktual yang diisi.');
    }

    saveDailyMutation.mutate({
      date: selectedDate,
      records
    });
  };

  const handleSetTargetAll = (targetNum) => {
    setDailyInputs(prev => {
      const next = { ...prev };
      Object.keys(next).forEach(empId => {
        next[empId] = { ...next[empId], targetUnits: targetNum };
      });
      return next;
    });
  };

  const openAddRate = () => {
    setEditingRate(null);
    setRateForm({ jobCode: '', jobName: '', unit: 'PCS', defaultTarget: 1000, targetWage: 50000, description: '' });
    setIsRateModalOpen(true);
  };

  const openEditRate = (rate) => {
    setEditingRate(rate);
    setRateForm({
      id: rate.id,
      jobCode: rate.jobCode,
      jobName: rate.jobName,
      unit: rate.unit,
      defaultTarget: rate.defaultTarget,
      targetWage: rate.targetWage,
      description: rate.description || ''
    });
    setIsRateModalOpen(true);
  };

  const handleSaveRate = (e) => {
    e.preventDefault();
    if (!rateForm.jobCode || !rateForm.jobName) return alert('Kode dan nama pekerjaan wajib diisi.');
    upsertRateMutation.mutate(rateForm);
  };

  return (
    <div className="space-y-6">
      {/* Sub Header & Navigation */}
      <div className="bg-card p-4 rounded-2xl border border-border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2 bg-secondary p-1 rounded-xl">
          <button
            onClick={() => setSubTab('DAILY')}
            className={`px-5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center gap-2 transition-all ${
              subTab === 'DAILY' ? 'bg-primary-light text-primary shadow-sm' : 'text-foreground/70 hover:text-foreground'
            }`}
          >
            <Target className="w-4 h-4" /> {t('bhlTarget.tabDailyInput', 'Input Capaian Harian')}
          </button>
          <button
            onClick={() => setSubTab('LEDGER')}
            className={`px-5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center gap-2 transition-all ${
              subTab === 'LEDGER' ? 'bg-primary-light text-primary shadow-sm' : 'text-foreground/70 hover:text-foreground'
            }`}
          >
            <BookOpen className="w-4 h-4" /> Buku Besar Akumulasi
          </button>
          <button
            onClick={() => setSubTab('RATES')}
            className={`px-5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center gap-2 transition-all ${
              subTab === 'RATES' ? 'bg-primary-light text-primary shadow-sm' : 'text-foreground/70 hover:text-foreground'
            }`}
          >
            <Layers className="w-4 h-4" /> {t('bhlTarget.tabCatalog', 'Katalog Tarif & Pekerjaan')}
          </button>
        </div>

        {subTab === 'DAILY' && (
          <div className="flex items-center gap-3">
            <button
              onClick={() => handleSetTargetAll(1000)}
              className="px-3 py-2 bg-secondary hover:bg-secondary/80 text-foreground text-xs font-bold rounded-xl border border-border flex items-center gap-1.5 transition-all"
              title={t('bhlTarget.setTarget1000Tip', 'Set target 1000 pcs untuk semua baris')}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" /> Set Target 1.000
            </button>
            <button
              onClick={handleSaveAllDaily}
              disabled={saveDailyMutation.isPending}
              className="px-5 py-2 bg-primary hover:opacity-90 text-primary-foreground text-xs font-bold rounded-xl shadow-sm flex items-center gap-2 transition-all"
            >
              {saveDailyMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {t('bhlTarget.saveOutputBtn', 'Simpan Hasil Kerja')}
            </button>
          </div>
        )}

        {subTab === 'RATES' && (
          <button
            onClick={openAddRate}
            className="px-4 py-2 bg-primary hover:opacity-90 text-primary-foreground text-xs font-bold rounded-xl shadow-sm flex items-center gap-2 transition-all"
          >
            <Plus className="w-4 h-4" /> {t('bhlTarget.addJobTypeBtn', 'Tambah Jenis Pekerjaan')}
          </button>
        )}
      </div>

      {/* ─── TAB 1: INPUT CAPAIAN HARIAN ──────────────────────── */}
      {subTab === 'DAILY' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="bg-card p-4 rounded-2xl border border-border shadow-sm flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2 bg-secondary px-3 py-2 rounded-xl border border-border">
                <Calendar className="w-4 h-4 text-primary" />
                <span className="font-bold text-foreground/70 uppercase">{t('bhlTarget.targetDateLabel', 'Tanggal Target:')}</span>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="bg-transparent font-bold text-foreground outline-none cursor-pointer"
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-foreground/40 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={t('bhlTarget.searchPlaceholder', 'Cari BHL / NIK...')}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="bg-secondary border border-border rounded-xl pl-9 pr-3 py-2 text-foreground font-semibold placeholder:text-foreground/40 outline-none"
                />
              </div>

              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="bg-secondary border border-border rounded-xl px-3 py-2 text-foreground font-semibold outline-none cursor-pointer"
              >
                <option value="">{t('common.allDepartments', 'Semua Departemen')}</option>
                {[...new Set(targetEmployees.map(e => e.department?.name || e.dept).filter(Boolean))].map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Table Input Hasil Target */}
          <div className="bg-card border border-border shadow-sm rounded-2xl overflow-hidden">
            <div className="overflow-x-auto min-h-[350px]">
              <table className="w-full text-left text-xs">
                <thead className="bg-secondary/70 text-[10px] font-bold text-foreground/70 uppercase tracking-wider border-b border-border">
                  <tr>
                    <th className="px-4 py-3.5 w-10 text-center">No</th>
                    <th className="px-4 py-3.5">{t('bhlTarget.colWorker', 'Karyawan BHL')}</th>
                    <th className="px-4 py-3.5">{t('common.section', 'Bagian')}</th>
                    <th className="px-4 py-3.5">{t('bhlTarget.colActivity', 'Pekerjaan / Aktivitas')}</th>
                    <th className="px-3 py-3.5 text-center w-28">{t('bhlTarget.colTargetPcs', 'Target (Pcs)')}</th>
                    <th className="px-3 py-3.5 text-center w-32">{t('bhlTarget.colActualPcs', 'Realisasi (Pcs)')}</th>
                    <th className="px-3 py-3.5 text-center w-28">Selisih (+/-)</th>
                    <th className="px-3 py-3.5 text-right w-32">{t('bhlTarget.colDailyWage', 'Upah Harian')}</th>
                    <th className="px-4 py-3.5">{t('common.notes', 'Catatan')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {dailyLoading || empLoading ? (
                    <tr>
                      <td colSpan={9} className="text-center py-20">
                        <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto mb-2" />
                        <span className="text-foreground/50 font-bold">{t('bhlTarget.loadingTarget', 'Memuat data target BHL...')}</span>
                      </td>
                    </tr>
                  ) : filteredEmployees.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="text-center py-20 text-foreground/50">
                        {t('bhlTarget.noMatchingWorkers', 'Tidak ada data BHL target yang sesuai dengan filter.')}
                      </td>
                    </tr>
                  ) : (
                    filteredEmployees.map((emp, idx) => {
                      const input = dailyInputs[emp.dbId] || {};
                      const job = jobRates.find(j => j.id === Number(input.jobRateId)) || jobRates[0];
                      const targetVal = Number(input.targetUnits || 1000);
                      const actualVal = input.actualUnits !== '' ? Number(input.actualUnits) : null;
                      const diff = actualVal !== null ? actualVal - targetVal : null;
                      const ratePerUnit = job?.ratePerUnit || 50;
                      const earned = actualVal !== null ? Math.round(actualVal * ratePerUnit) : 0;

                      return (
                        <tr key={emp.dbId} className="hover:bg-secondary/40 transition-colors">
                          <td className="px-4 py-3 text-center text-foreground/50 font-medium">{idx + 1}</td>
                          <td className="px-4 py-3">
                            <div className="font-bold text-foreground uppercase">{emp.name}</div>
                            <div className="text-[10px] text-foreground/50 font-medium">{emp.employeeCode}</div>
                          </td>
                          <td className="px-4 py-3 text-foreground/80 font-semibold">{emp.section || emp.department?.name || '-'}</td>
                          
                          {/* Pekerjaan */}
                          <td className="px-4 py-3">
                            <select
                              value={input.jobRateId || ''}
                              onChange={(e) => handleDailyChange(emp.dbId, 'jobRateId', e.target.value)}
                              className="bg-secondary border border-border rounded-lg px-2.5 py-1.5 text-xs font-semibold text-foreground outline-none cursor-pointer max-w-[200px] truncate"
                            >
                              {jobRates.map(jr => (
                                <option key={jr.id} value={jr.id}>
                                  {jr.jobName} (Rp {jr.ratePerUnit}/{jr.unit})
                                </option>
                              ))}
                            </select>
                          </td>

                          {/* Target Units */}
                          <td className="px-3 py-3 text-center">
                            <input
                              type="number"
                              value={input.targetUnits ?? 1000}
                              onChange={(e) => handleDailyChange(emp.dbId, 'targetUnits', e.target.value)}
                              className="w-24 text-center bg-secondary border border-border rounded-lg px-2 py-1.5 font-bold text-foreground outline-none"
                            />
                          </td>

                          {/* Realisasi Actual Units */}
                          <td className="px-3 py-3 text-center">
                            <input
                              type="number"
                              placeholder="0"
                              value={input.actualUnits ?? ''}
                              onChange={(e) => handleDailyChange(emp.dbId, 'actualUnits', e.target.value)}
                              className="w-28 text-center bg-card border-2 border-primary/40 focus:border-primary rounded-lg px-2 py-1.5 font-black text-foreground outline-none shadow-sm"
                            />
                          </td>

                          {/* Selisih Badge */}
                          <td className="px-3 py-3 text-center">
                            {diff === null ? (
                              <span className="text-foreground/40 font-bold">-</span>
                            ) : diff > 0 ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <TrendingUp className="w-3 h-3" /> +{diff}
                              </span>
                            ) : diff < 0 ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                <TrendingDown className="w-3 h-3" /> {diff}
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                Pas (0)
                              </span>
                            )}
                          </td>

                          {/* Upah Harian Dihasilkan */}
                          <td className="px-3 py-3 text-right font-black text-emerald-700">
                            {actualVal !== null ? `Rp ${earned.toLocaleString('id-ID')}` : '-'}
                          </td>

                          {/* Catatan */}
                          <td className="px-4 py-3">
                            <input
                              type="text"
                              placeholder={t('common.notesPlaceholder', 'Keterangan...')}
                              value={input.notes || ''}
                              onChange={(e) => handleDailyChange(emp.dbId, 'notes', e.target.value)}
                              className="w-full bg-secondary border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground placeholder:text-foreground/40 outline-none"
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ─── TAB 2: BUKU BESAR AKUMULASI (LEDGER) ─────────────── */}
      {subTab === 'LEDGER' && (
        <div className="space-y-4">
          <div className="bg-card p-4 rounded-2xl border border-border shadow-sm flex items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-3">
              <Calendar className="w-4 h-4 text-primary" />
              <span className="font-bold text-foreground/70 uppercase">{t('bhlTarget.selectMonthLabel', 'Pilih Periode Bulan:')}</span>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-secondary border border-border rounded-xl px-3 py-1.5 font-bold text-foreground cursor-pointer outline-none"
              />
            </div>
            <div className="text-foreground/60">
              Menampilkan akumulasi target & carry-over hasil kerja sepanjang bulan {selectedMonth}
            </div>
          </div>

          <div className="bg-card border border-border shadow-sm rounded-2xl overflow-hidden">
            <div className="overflow-x-auto min-h-[350px]">
              <table className="w-full text-left text-xs">
                <thead className="bg-secondary/70 text-[10px] font-bold text-foreground/70 uppercase tracking-wider border-b border-border">
                  <tr>
                    <th className="px-4 py-3.5 w-10 text-center">No</th>
                    <th className="px-4 py-3.5">{t('bhlTarget.colWorker', 'Karyawan BHL')}</th>
                    <th className="px-4 py-3.5">{t('common.section', 'Bagian')}</th>
                    <th className="px-4 py-3.5">{t('bhlTarget.colJob', 'Pekerjaan')}</th>
                    <th className="px-3 py-3.5 text-center">{t('bhlTarget.colTargetDays', 'Hari Kerja Target')}</th>
                    <th className="px-3 py-3.5 text-center">{t('bhlTarget.colTotalTarget', 'Total Target')}</th>
                    <th className="px-3 py-3.5 text-center">{t('bhlTarget.colTotalActual', 'Total Realisasi')}</th>
                    <th className="px-3 py-3.5 text-center">{t('bhlTarget.colAccumBalance', 'Saldo Akumulasi')}</th>
                    <th className="px-4 py-3.5 text-right">{t('bhlTarget.colAccumWage', 'Total Upah Akumulasi')}</th>
                    <th className="px-4 py-3.5 text-center">{t('bhlTarget.colDailyDetail', 'Rincian Hari')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {ledgerLoading ? (
                    <tr>
                      <td colSpan={10} className="text-center py-20">
                        <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto mb-2" />
                        <span className="text-foreground/50 font-bold">{t('bhlTarget.loadingLedger', 'Menghitung buku besar akumulasi...')}</span>
                      </td>
                    </tr>
                  ) : ledgerList.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="text-center py-20 text-foreground/50">
                        Belum ada catatan target pada bulan {selectedMonth}.
                      </td>
                    </tr>
                  ) : (
                    ledgerList.map((row, idx) => {
                      const bal = row.accumulatedBalance;
                      return (
                        <tr key={row.employeeId} className="hover:bg-secondary/40 transition-colors">
                          <td className="px-4 py-3 text-center text-foreground/50 font-medium">{idx + 1}</td>
                          <td className="px-4 py-3 font-bold text-foreground uppercase">
                            <div>{row.employeeName}</div>
                            <div className="text-[10px] text-foreground/50 font-medium">{row.employeeCode}</div>
                          </td>
                          <td className="px-4 py-3 text-foreground/80 font-semibold">{row.section}</td>
                          <td className="px-4 py-3 text-foreground/80">{row.jobName}</td>
                          <td className="px-3 py-3 text-center font-bold">{row.daysWorked} {t('common.days', 'Hari')}</td>
                          <td className="px-3 py-3 text-center font-semibold text-foreground/70">{row.totalTargetUnits.toLocaleString('id-ID')} Pcs</td>
                          <td className="px-3 py-3 text-center font-bold text-foreground">{row.totalActualUnits.toLocaleString('id-ID')} Pcs</td>
                          
                          {/* Saldo Akumulasi */}
                          <td className="px-3 py-3 text-center">
                            {bal > 0 ? (
                              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <TrendingUp className="w-3.5 h-3.5" /> +{bal.toLocaleString('id-ID')} Pcs
                              </span>
                            ) : bal < 0 ? (
                              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black bg-rose-50 text-rose-700 border border-rose-200">
                                <TrendingDown className="w-3.5 h-3.5" /> {bal.toLocaleString('id-ID')} Pcs
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                Tepat (0 Pcs)
                              </span>
                            )}
                          </td>

                          {/* Upah Akumulasi */}
                          <td className="px-4 py-3 text-right font-black text-emerald-700 text-sm">
                            Rp {row.totalWageEarned.toLocaleString('id-ID')}
                          </td>

                          {/* Rincian Hari */}
                          <td className="px-4 py-3 text-center">
                            <button
                              onClick={() => setSelectedHistoryEmp(row)}
                              className="px-3 py-1 bg-secondary hover:bg-primary-light hover:text-primary rounded-lg font-bold text-[11px] border border-border transition-all"
                            >
                              Lihat {row.history.length} Hari
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ─── TAB 3: KATALOG TARIF & PEKERJAAN ─────────────────── */}
      {subTab === 'RATES' && (
        <div className="bg-card border border-border shadow-sm rounded-2xl overflow-hidden p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-base text-foreground">{t('bhlTarget.catalogTitle', 'Katalog Pekerjaan & Standar Tarif Borongan')}</h3>
              <p className="text-xs text-foreground/60 mt-0.5">{t('bhlTarget.catalogDesc', 'Daftar rasio standar target kuota terhadap nominal upah yang dibayarkan')}</p>
            </div>
          </div>

          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/70 text-[10px] font-bold text-foreground/70 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">{t('bhlTarget.colCode', 'Kode')}</th>
                  <th className="px-4 py-3">{t('bhlTarget.colActivityName', 'Nama Aktivitas / Pekerjaan')}</th>
                  <th className="px-4 py-3 text-center">{t('bhlTarget.colUnit', 'Satuan')}</th>
                  <th className="px-4 py-3 text-center">{t('bhlTarget.colStdTarget', 'Target Standar')}</th>
                  <th className="px-4 py-3 text-right">{t('bhlTarget.colTargetWageVal', 'Nilai Upah Target')}</th>
                  <th className="px-4 py-3 text-right">{t('bhlTarget.colUnitRate', 'Tarif Satuan (Rate)')}</th>
                  <th className="px-4 py-3">{t('common.description', 'Deskripsi')}</th>
                  <th className="px-4 py-3 text-center">{t('common.actions', 'Aksi')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {ratesLoading ? (
                  <tr>
                    <td colSpan={8} className="text-center py-10">
                      <Loader2 className="w-6 h-6 animate-spin text-primary mx-auto" />
                    </td>
                  </tr>
                ) : jobRates.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-10 text-foreground/50">
                      {t('bhlTarget.emptyCatalog', 'Belum ada katalog pekerjaan target. Silakan klik tombol "Tambah Jenis Pekerjaan".')}
                    </td>
                  </tr>
                ) : (
                  jobRates.map(jr => (
                    <tr key={jr.id} className="hover:bg-secondary/40 transition-colors">
                      <td className="px-4 py-3 font-bold text-primary">{jr.jobCode}</td>
                      <td className="px-4 py-3 font-bold text-foreground">{jr.jobName}</td>
                      <td className="px-4 py-3 text-center font-semibold uppercase">{jr.unit}</td>
                      <td className="px-4 py-3 text-center font-bold">{jr.defaultTarget.toLocaleString('id-ID')}</td>
                      <td className="px-4 py-3 text-right font-semibold">Rp {jr.targetWage.toLocaleString('id-ID')}</td>
                      <td className="px-4 py-3 text-right font-black text-emerald-600">Rp {jr.ratePerUnit} / {jr.unit}</td>
                      <td className="px-4 py-3 text-foreground/60">{jr.description || '-'}</td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            onClick={() => openEditRate(jr)}
                            className="p-1.5 rounded-lg text-foreground/60 hover:text-blue-600 hover:bg-blue-50"
                            title={t('common.edit', 'Edit')}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              if (window.confirm(`Hapus tarif pekerjaan ${jr.jobName}?`)) {
                                deleteRateMutation.mutate(jr.id);
                              }
                            }}
                            className="p-1.5 rounded-lg text-foreground/60 hover:text-rose-600 hover:bg-rose-50"
                            title={t('common.delete', 'Hapus')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Tambah/Edit Katalog Tarif */}
      {isRateModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-card border border-border w-full max-w-md rounded-3xl p-6 shadow-xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="font-bold text-foreground text-base">
                {editingRate ? t('bhlTarget.editRateTitle', 'Edit Pekerjaan Target BHL') : t('bhlTarget.addRateTitle', 'Tambah Pekerjaan Target BHL')}
              </h3>
              <button onClick={() => setIsRateModalOpen(false)} className="text-foreground/50 hover:text-foreground text-lg">✕</button>
            </div>

            <form onSubmit={handleSaveRate} className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-foreground/70 uppercase tracking-wider block mb-1">
                  {t('bhlTarget.jobCodeLabel', 'Kode Pekerjaan')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder={t('bhlTarget.jobCodePlaceholder', 'Misal: TRIM-01, SEW-02')}
                  value={rateForm.jobCode}
                  onChange={(e) => setRateForm({ ...rateForm, jobCode: e.target.value })}
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 font-bold uppercase text-foreground"
                />
              </div>

              <div>
                <label className="font-bold text-foreground/70 uppercase tracking-wider block mb-1">
                  {t('bhlTarget.jobNameLabel', 'Nama Pekerjaan')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder={t('bhlTarget.jobNamePlaceholder', 'Misal: Buang Benang Kaos Oblong')}
                  value={rateForm.jobName}
                  onChange={(e) => setRateForm({ ...rateForm, jobName: e.target.value })}
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 font-semibold text-foreground"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-foreground/70 uppercase tracking-wider block mb-1">{t('bhlTarget.colUnit', 'Satuan')}</label>
                  <input
                    type="text"
                    required
                    value={rateForm.unit}
                    onChange={(e) => setRateForm({ ...rateForm, unit: e.target.value })}
                    className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 font-bold uppercase text-foreground"
                  />
                </div>
                <div>
                  <label className="font-bold text-foreground/70 uppercase tracking-wider block mb-1">
                    Target Standar <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    value={rateForm.defaultTarget}
                    onChange={(e) => setRateForm({ ...rateForm, defaultTarget: e.target.value })}
                    className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 font-bold text-foreground"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-foreground/70 uppercase tracking-wider block mb-1">
                  {t('bhlTarget.targetWageLabel', 'Nilai Upah untuk Target di Atas (Rp)')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  required
                  placeholder="50000"
                  value={rateForm.targetWage}
                  onChange={(e) => setRateForm({ ...rateForm, targetWage: e.target.value })}
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 font-black text-emerald-700 text-sm"
                />
                <p className="text-[10px] text-foreground/50 mt-1">
                  Tarif Satuan terhitung: Rp {(rateForm.defaultTarget ? (rateForm.targetWage / rateForm.defaultTarget).toFixed(2) : 0)} / {rateForm.unit || 'PCS'}
                </p>
              </div>

              <div>
                <label className="font-bold text-foreground/70 uppercase tracking-wider block mb-1">{t('common.notes', 'Keterangan')}</label>
                <input
                  type="text"
                  value={rateForm.description}
                  onChange={(e) => setRateForm({ ...rateForm, description: e.target.value })}
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-foreground"
                />
              </div>

              <div className="pt-3 border-t border-border flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsRateModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-border text-foreground/70 hover:bg-secondary font-bold"
                >
                  {t('common.cancel', 'Batal')}
                </button>
                <button
                  type="submit"
                  disabled={upsertRateMutation.isPending}
                  className="px-5 py-2 rounded-xl bg-primary hover:opacity-90 text-primary-foreground font-bold flex items-center gap-1.5 shadow-sm"
                >
                  {upsertRateMutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {t('masterDataBhl.quickJob.saveBtn', 'Simpan Pekerjaan')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Riwayat Hari demi Hari (History Detail) */}
      {selectedHistoryEmp && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-card border border-border w-full max-w-2xl rounded-3xl p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div>
                <h3 className="font-bold text-foreground text-base">{selectedHistoryEmp.employeeName}</h3>
                <p className="text-xs text-foreground/50 font-semibold">{selectedHistoryEmp.employeeCode} · {selectedHistoryEmp.section} · Periode {selectedMonth}</p>
              </div>
              <button onClick={() => setSelectedHistoryEmp(null)} className="text-foreground/50 hover:text-foreground text-lg">✕</button>
            </div>

            <div className="overflow-x-auto border border-border rounded-xl max-h-[350px]">
              <table className="w-full text-left text-xs">
                <thead className="bg-secondary/70 text-[10px] font-bold text-foreground/70 uppercase tracking-wider sticky top-0">
                  <tr>
                    <th className="px-3 py-2.5">{t('common.date', 'Tanggal')}</th>
                    <th className="px-3 py-2.5">{t('bhlTarget.colJob', 'Pekerjaan')}</th>
                    <th className="px-3 py-2.5 text-center">{t('bhlTarget.colTarget', 'Target')}</th>
                    <th className="px-3 py-2.5 text-center">{t('bhlTarget.colActual', 'Realisasi')}</th>
                    <th className="px-3 py-2.5 text-center">{t('bhlTarget.colDiff', 'Selisih')}</th>
                    <th className="px-3 py-2.5 text-right">{t('bhlTarget.colWage', 'Upah')}</th>
                    <th className="px-3 py-2.5">{t('common.notes', 'Catatan')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {selectedHistoryEmp.history.map((h, i) => (
                    <tr key={i} className="hover:bg-secondary/30">
                      <td className="px-3 py-2 font-bold">{h.date}</td>
                      <td className="px-3 py-2 text-foreground/80">{h.jobName}</td>
                      <td className="px-3 py-2 text-center text-foreground/70">{h.targetUnits}</td>
                      <td className="px-3 py-2 text-center font-bold text-foreground">{h.actualUnits}</td>
                      <td className="px-3 py-2 text-center font-bold">
                        {h.diff > 0 ? (
                          <span className="text-emerald-600">+{h.diff}</span>
                        ) : h.diff < 0 ? (
                          <span className="text-rose-600">{h.diff}</span>
                        ) : (
                          <span className="text-foreground/40">0</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-black text-emerald-700">Rp {h.earned.toLocaleString('id-ID')}</td>
                      <td className="px-3 py-2 text-foreground/50 text-[11px]">{h.notes || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pt-2 flex justify-between items-center text-xs font-bold">
              <span>Total Hasil: {selectedHistoryEmp.totalActualUnits} Pcs (Saldo: {selectedHistoryEmp.accumulatedBalance > 0 ? `+${selectedHistoryEmp.accumulatedBalance}` : selectedHistoryEmp.accumulatedBalance} Pcs)</span>
              <span className="text-emerald-700 text-sm">{t('bhlTarget.totalWageLabel', 'Total Upah')}: Rp {selectedHistoryEmp.totalWageEarned.toLocaleString('id-ID')}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
