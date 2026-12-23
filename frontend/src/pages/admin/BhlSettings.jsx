import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { 
  Settings as SettingsIcon, Save, Loader2, AlertCircle, Clock, 
  Plus, Trash2, Edit2, CheckCircle2, Building, Layers 
} from 'lucide-react';
import { settingsAPI, bhlScheduleAPI, payrollAPI } from '../../services/api';

export default function BhlSettings() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({});
  const [bhlPolicy, setBhlPolicy] = useState({
    bhlStandardHours: '8',
    bhlBreakMinutes: '60',
    bhlOvertimeEnabled: 'false',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState({ type: '', text: '' });

  // Schedule Modal State
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState(null);
  const [scheduleForm, setScheduleForm] = useState({
    deptName: '',
    sectionName: '',
    startTime: '07:30',
    endTime: '16:30',
    notes: ''
  });

  const { data: settingsData, isLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: settingsAPI.getAll,
  });

  const { data: payrollConfigData } = useQuery({
    queryKey: ['payroll-config'],
    queryFn: payrollAPI.getConfig,
  });

  const { data: scheduleRulesData, isLoading: isRulesLoading } = useQuery({
    queryKey: ['bhl-schedule-rules'],
    queryFn: bhlScheduleAPI.getRules,
  });
  const scheduleRules = scheduleRulesData?.data || [];

  useEffect(() => {
    if (settingsData?.data) {
      setFormData(settingsData.data);
    }
  }, [settingsData]);

  useEffect(() => {
    if (payrollConfigData?.data) {
      setBhlPolicy({
        bhlStandardHours: payrollConfigData.data.bhlStandardHours ?? '8',
        bhlBreakMinutes: payrollConfigData.data.bhlBreakMinutes ?? '60',
        bhlOvertimeEnabled: payrollConfigData.data.bhlOvertimeEnabled ?? 'false',
      });
    }
  }, [payrollConfigData]);

  const updateSettingsMutation = useMutation({
    mutationFn: async ({ settingsPayload, policyPayload }) => {
      await Promise.all([
        settingsAPI.update(settingsPayload),
        payrollAPI.updateConfig(policyPayload),
      ]);
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['settings']);
      queryClient.invalidateQueries(['payroll-config']);
      queryClient.invalidateQueries(['bhl-payroll-preview']);
      setSaveMessage({ type: 'success', text: t('bhlSettings.alertSuccessSave') || 'Pengaturan BHL berhasil disimpan!' });
      setTimeout(() => setSaveMessage({ type: '', text: '' }), 3000);
    },
    onError: (error) => {
      setSaveMessage({ type: 'error', text: error.message || t('bhlSettings.alertFailSave') || 'Gagal menyimpan pengaturan.' });
    },
    onSettled: () => setIsSaving(false)
  });

  const upsertScheduleMutation = useMutation({
    mutationFn: bhlScheduleAPI.upsertRule,
    onSuccess: () => {
      queryClient.invalidateQueries(['bhl-schedule-rules']);
      setIsScheduleModalOpen(false);
      setEditingSchedule(null);
      setScheduleForm({ deptName: '', sectionName: '', startTime: '07:30', endTime: '16:30', notes: '' });
    },
    onError: (error) => alert('Gagal menyimpan jadwal: ' + error.message)
  });

  const deleteScheduleMutation = useMutation({
    mutationFn: bhlScheduleAPI.deleteRule,
    onSuccess: () => queryClient.invalidateQueries(['bhl-schedule-rules']),
    onError: (error) => alert('Gagal menghapus jadwal: ' + error.message)
  });

  const handleInputChange = (key, value) => {
    setFormData(prev => ({ ...prev, [key]: value }));
  };

  const handleSave = () => {
    setIsSaving(true);
    const settingsPayload = {
      bhlContractStatus: formData.bhlContractStatus || 'NON_KONTRAK',
      bhlPaymentScheme: formData.bhlPaymentScheme || 'HARIAN',
      bhlDefaultDailyWage: formData.bhlDefaultDailyWage || '0',
    };
    const policyPayload = {
      bhlStandardHours: String(Math.max(1, parseFloat(bhlPolicy.bhlStandardHours) || 8)),
      bhlBreakMinutes: String(Math.max(0, parseInt(bhlPolicy.bhlBreakMinutes, 10) || 0)),
      bhlOvertimeEnabled: bhlPolicy.bhlOvertimeEnabled === 'true' ? 'true' : 'false',
    };
    updateSettingsMutation.mutate({ settingsPayload, policyPayload });
  };

  const openAddScheduleModal = () => {
    setEditingSchedule(null);
    setScheduleForm({ deptName: '', sectionName: '', startTime: '07:30', endTime: '16:30', notes: '' });
    setIsScheduleModalOpen(true);
  };

  const openEditScheduleModal = (rule) => {
    setEditingSchedule(rule);
    setScheduleForm({
      id: rule.id,
      deptName: rule.deptName,
      sectionName: rule.sectionName || '',
      startTime: rule.startTime,
      endTime: rule.endTime,
      notes: rule.notes || ''
    });
    setIsScheduleModalOpen(true);
  };

  const handleSaveSchedule = (e) => {
    e.preventDefault();
    if (!scheduleForm.deptName || !scheduleForm.startTime || !scheduleForm.endTime) {
      return alert('Departemen, Jam Masuk, dan Jam Keluar wajib diisi.');
    }
    upsertScheduleMutation.mutate(scheduleForm);
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600 mb-4" />
        <p className="text-sm font-semibold text-foreground/70 uppercase tracking-widest">{t('common.loading')}</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      {/* Kartu 1: Konfigurasi Default Umum BHL */}
      <div className="bg-card p-8 border border-border shadow-sm rounded-3xl">
        <div className="flex items-center gap-4 mb-8 pb-6 border-b border-border">
          <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center border border-blue-100">
            <SettingsIcon className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-foreground tracking-tight">{t('bhlSettings.title')}</h2>
            <p className="text-xs font-semibold text-foreground/70 uppercase tracking-wider mt-1">{t('bhlSettings.subtitle')}</p>
          </div>
        </div>

        {saveMessage.text && (
          <div className={`mb-6 p-4 rounded-xl flex items-center gap-3 text-sm font-bold ${saveMessage.type === 'success' ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
            <AlertCircle className="w-5 h-5" /> {saveMessage.text}
          </div>
        )}

        <div className="space-y-6">
          <div className="space-y-2">
            <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('bhlSettings.defaultStatusLabel')}</label>
            <select 
              value={formData.bhlContractStatus || 'NON_KONTRAK'}
              onChange={(e) => handleInputChange('bhlContractStatus', e.target.value)}
              className="w-full bg-secondary border border-border rounded-xl px-5 py-3.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all appearance-none cursor-pointer"
            >
              <option value="KONTRAK">{t('bhlSettings.statusContract')}</option>
              <option value="NON_KONTRAK">{t('bhlSettings.statusFreelance')}</option>
            </select>
            <p className="text-[10px] text-foreground/50 font-medium ml-1">{t('bhlSettings.defaultStatusHelp')}</p>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('bhlSettings.defaultWageSchemeLabel')}</label>
            <select 
              value={formData.bhlPaymentScheme || 'HARIAN'}
              onChange={(e) => handleInputChange('bhlPaymentScheme', e.target.value)}
              className="w-full bg-secondary border border-border rounded-xl px-5 py-3.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all appearance-none cursor-pointer"
            >
              <option value="HARIAN">{t('bhlSettings.schemeDaily')}</option>
              <option value="BORONGAN">{t('bhlSettings.schemeProject')}</option>
            </select>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('bhlSettings.defaultDailyWageLabel')}</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-foreground/50">Rp</span>
              <input 
                type="number"
                value={formData.bhlDefaultDailyWage || ''}
                onChange={(e) => handleInputChange('bhlDefaultDailyWage', e.target.value)}
                placeholder={t('bhlSettings.defaultDailyWagePlaceholder')}
                className="w-full bg-secondary border border-border rounded-xl pl-12 pr-5 py-3.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
            </div>
            <p className="text-[10px] text-foreground/50 font-medium ml-1">{t('bhlSettings.defaultDailyWageHelp')}</p>
          </div>

          {/* Kebijakan Perhitungan Jam Kerja, Istirahat & Lembur BHL Harian Flat */}
          <div className="pt-5 border-t border-border space-y-4">
            <div>
              <h3 className="text-sm font-bold text-foreground">{t('bhlSettings.policy.title', 'Kebijakan Perhitungan Upah BHL Harian (Flat)')}</h3>
              <p className="text-[11px] text-foreground/60 mt-0.5">
                {t('bhlSettings.policy.subtitle', 'Atur jam kerja standar harian, potongan jam istirahat, dan apakah jam lebih dihitung lembur otomatis.')}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">
                  {t('bhlSettings.policy.standardHoursLabel', 'Jam Kerja Standar / Hari')}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="1"
                    max="24"
                    step="0.5"
                    value={bhlPolicy.bhlStandardHours}
                    onChange={(e) => setBhlPolicy(prev => ({ ...prev, bhlStandardHours: e.target.value }))}
                    className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-foreground/50">{t('common.hours', 'Jam')}</span>
                </div>
                <p className="text-[10px] text-foreground/50 ml-1">{t('bhlSettings.policy.standardHoursHelp', 'Default: 8 jam (= 100% upah harian)')}</p>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">
                  {t('bhlSettings.policy.breakMinutesLabel', 'Potongan Jam Istirahat')}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    max="180"
                    step="15"
                    value={bhlPolicy.bhlBreakMinutes}
                    onChange={(e) => setBhlPolicy(prev => ({ ...prev, bhlBreakMinutes: e.target.value }))}
                    className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-foreground/50">{t('common.minutes', 'Menit')}</span>
                </div>
                <p className="text-[10px] text-foreground/50 ml-1">{t('bhlSettings.policy.breakMinutesHelp', 'Mis. 60 mnt (07:30–16:30 = 8 jam bersih)')}</p>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">
                  {t('bhlSettings.policy.autoOvertimeLabel', 'Lembur Otomatis BHL')}
                </label>
                <select
                  value={bhlPolicy.bhlOvertimeEnabled}
                  onChange={(e) => setBhlPolicy(prev => ({ ...prev, bhlOvertimeEnabled: e.target.value }))}
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
                >
                  <option value="false">{t('bhlSettings.policy.overtimeNo', 'Tidak (Maks. 100% Upah Harian)')}</option>
                  <option value="true">{t('bhlSettings.policy.overtimeYes', 'Ya (Hitung Jam Lebih Per Jam)')}</option>
                </select>
                <p className="text-[10px] text-foreground/50 ml-1">{t('bhlSettings.policy.autoOvertimeHelp', 'Bila Ya, jam kerja > standar dibayar per jam')}</p>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-border flex justify-end">
            <button 
              onClick={handleSave}
              disabled={isSaving}
              className="px-8 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-sm hover:shadow-md transition-all flex items-center gap-2 disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {isSaving ? t('common.saving') : t('bhlSettings.saveSettingsBtn')}
            </button>
          </div>
        </div>
      </div>

      {/* Kartu 2: Pengaturan Jam Masuk & Jam Keluar Default BHL per Bagian / Departemen */}
      <div className="bg-card p-8 border border-border shadow-sm rounded-3xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-6 border-b border-border">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center border border-amber-100">
              <Clock className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-foreground tracking-tight">{t('bhlSettings.schedules.title', 'Default Jam Kerja BHL per Bagian')}</h2>
              <p className="text-xs text-foreground/70 mt-1">{t('bhlSettings.schedules.subtitle', 'Konfigurasi jam masuk & jam pulang otomatis saat input absen BHL')}</p>
            </div>
          </div>
          <button
            onClick={openAddScheduleModal}
            className="px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-sm transition-all"
          >
            <Plus className="w-4 h-4" /> {t('bhlSettings.schedules.addBtn', 'Tambah Jadwal Bagian')}
          </button>
        </div>

        {isRulesLoading ? (
          <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-amber-600" /></div>
        ) : scheduleRules.length === 0 ? (
          <div className="text-center py-8 border border-dashed border-border rounded-2xl text-foreground/50 text-xs">
            Belum ada jadwal bagian khusus BHL. Jadwal default sistem: 07:30 - 16:30.
          </div>
        ) : (
          <div className="overflow-x-auto border border-border rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/70 text-[10px] font-bold text-foreground/70 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">{t('common.department', 'Departemen')}</th>
                  <th className="px-4 py-3">{t('bhlSettings.schedules.colSection', 'Bagian (Section)')}</th>
                  <th className="px-4 py-3 text-center">{t('attendancePage.colCheckIn', 'Jam Masuk')}</th>
                  <th className="px-4 py-3 text-center">{t('attendancePage.colCheckOut', 'Jam Keluar')}</th>
                  <th className="px-4 py-3">{t('common.notes', 'Catatan')}</th>
                  <th className="px-4 py-3 text-center">{t('common.actions', 'Aksi')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {scheduleRules.map((rule) => (
                  <tr key={rule.id} className="hover:bg-secondary/40 transition-colors">
                    <td className="px-4 py-3 font-bold text-foreground">{rule.deptName}</td>
                    <td className="px-4 py-3 text-foreground/80">{rule.sectionName || <span className="text-foreground/40 italic">{t('common.allSections', 'Semua Bagian')}</span>}</td>
                    <td className="px-4 py-3 text-center font-bold text-emerald-600 bg-emerald-50/50 rounded-lg">{rule.startTime}</td>
                    <td className="px-4 py-3 text-center font-bold text-blue-600 bg-blue-50/50 rounded-lg">{rule.endTime}</td>
                    <td className="px-4 py-3 text-foreground/60">{rule.notes || '-'}</td>
                    <td className="px-4 py-3 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          onClick={() => openEditScheduleModal(rule)}
                          className="p-1.5 rounded-lg text-foreground/60 hover:text-blue-600 hover:bg-blue-50"
                          title={t('common.edit', 'Edit')}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            if (window.confirm(`Hapus jadwal untuk ${rule.deptName} ${rule.sectionName || ''}?`)) {
                              deleteScheduleMutation.mutate(rule.id);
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
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Tambah/Edit Jadwal BHL */}
      {isScheduleModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-card border border-border w-full max-w-md rounded-3xl p-6 shadow-xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="font-bold text-foreground text-base">
                {editingSchedule ? t('bhlSettings.schedules.editTitle', 'Edit Jadwal Jam Kerja BHL') : t('bhlSettings.schedules.addTitle', 'Tambah Jadwal Jam Kerja BHL')}
              </h3>
              <button 
                onClick={() => setIsScheduleModalOpen(false)}
                className="text-foreground/50 hover:text-foreground text-lg"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveSchedule} className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-foreground/70 uppercase tracking-wider block mb-1">
                  {t('bhlSettings.schedules.deptName', 'Nama Departemen')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder={t('bhlSettings.schedules.deptPlaceholder', 'Misal: PRODUKSI, MAINTENANCE, WWTP, FINISHING')}
                  value={scheduleForm.deptName}
                  onChange={(e) => setScheduleForm({ ...scheduleForm, deptName: e.target.value })}
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-foreground font-semibold"
                />
              </div>

              <div>
                <label className="font-bold text-foreground/70 uppercase tracking-wider block mb-1">
                  {t('bhlSettings.schedules.sectionLabel', 'Bagian / Section')} <span className="text-foreground/40 font-normal">({t('common.optional', 'Opsional')})</span>
                </label>
                <input
                  type="text"
                  placeholder={t('bhlSettings.schedules.sectionPlaceholder', 'Misal: Buang Benang, Packing, Utility')}
                  value={scheduleForm.sectionName}
                  onChange={(e) => setScheduleForm({ ...scheduleForm, sectionName: e.target.value })}
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-foreground"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-foreground/70 uppercase tracking-wider block mb-1">
                    {t('attendancePage.colCheckIn', 'Jam Masuk')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="time"
                    required
                    value={scheduleForm.startTime}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, startTime: e.target.value })}
                    className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-foreground font-bold"
                  />
                </div>
                <div>
                  <label className="font-bold text-foreground/70 uppercase tracking-wider block mb-1">
                    {t('attendancePage.colCheckOut', 'Jam Keluar')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="time"
                    required
                    value={scheduleForm.endTime}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, endTime: e.target.value })}
                    className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-foreground font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-foreground/70 uppercase tracking-wider block mb-1">{t('common.notes', 'Catatan')}</label>
                <input
                  type="text"
                  placeholder={t('bhlSettings.schedules.notesPlaceholder', 'Catatan shift atau toleransi')}
                  value={scheduleForm.notes}
                  onChange={(e) => setScheduleForm({ ...scheduleForm, notes: e.target.value })}
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-foreground"
                />
              </div>

              <div className="pt-3 border-t border-border flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsScheduleModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-border text-foreground/70 hover:bg-secondary font-bold"
                >
                  {t('common.cancel', 'Batal')}
                </button>
                <button
                  type="submit"
                  disabled={upsertScheduleMutation.isPending}
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center gap-1.5 shadow-sm"
                >
                  {upsertScheduleMutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {t('backup.scheduled.saveBtn', 'Simpan Jadwal')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
