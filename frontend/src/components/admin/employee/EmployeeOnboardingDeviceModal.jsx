import { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Fingerprint, Monitor, Upload, CheckCircle2, AlertCircle, Loader2, X, Radio, Share2, Plus
} from 'lucide-react';
import { fingerprintAPI } from '../../../services/api';

const FINGER_OPTIONS = [
  { id: '1', name: 'Telunjuk Kanan (Disarankan)' },
  { id: '6', name: 'Telunjuk Kiri (Cadangan)' },
  { id: '0', name: 'Jempol Kanan' },
  { id: '5', name: 'Jempol Kiri' },
  { id: '2', name: 'Tengah Kanan' },
  { id: '7', name: 'Tengah Kiri' },
  { id: '3', name: 'Manis Kanan' },
  { id: '8', name: 'Manis Kiri' },
  { id: '4', name: 'Kelingking Kanan' },
  { id: '9', name: 'Kelingking Kiri' },
];

/**
 * Dialog Onboarding Biometrik yang muncul otomatis setelah admin menambahkan karyawan baru.
 * Mengurangi perulangan input manual di keypad mesin dan mencegah kesalahan ID / nama.
 */
const EmployeeOnboardingDeviceModal = ({ isOpen, employee, devices = [], onClose, onSynced }) => {
  const { t } = useTranslation();
  const [step, setStep] = useState('select'); // select | scanning | done
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [fingerId, setFingerId] = useState('1');
  const [isLoading, setIsLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [enrolledFingers, setEnrolledFingers] = useState([]);
  const [pushedOnly, setPushedOnly] = useState(false);
  const [selectedOtherDevices, setSelectedOtherDevices] = useState(new Set());
  const [distributeResults, setDistributeResults] = useState([]);

  const empLocationIds = useMemo(() => {
    if (!employee?.locationId) return new Set();
    return new Set(String(employee.locationId).split(',').map(s => s.trim()).filter(Boolean));
  }, [employee]);

  const sortedDevices = useMemo(() => {
    return [...(devices || [])].sort((a, b) => {
      const aMatch = a.locationId && empLocationIds.has(String(a.locationId)) ? 1 : 0;
      const bMatch = b.locationId && empLocationIds.has(String(b.locationId)) ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      const aOn = a.status === 'ONLINE' ? 1 : 0;
      const bOn = b.status === 'ONLINE' ? 1 : 0;
      return bOn - aOn;
    });
  }, [devices, empLocationIds]);

  const otherDevices = useMemo(() => {
    return sortedDevices.filter(d => String(d.id) !== String(selectedDeviceId));
  }, [sortedDevices, selectedDeviceId]);

  useEffect(() => {
    if (isOpen && employee) {
      setStep('select');
      setFingerId('1');
      setStatusMsg('');
      setErrorMsg('');
      setEnrolledFingers([]);
      setPushedOnly(false);
      setDistributeResults([]);
      if (sortedDevices.length > 0) {
        const preferred = sortedDevices[0];
        setSelectedDeviceId(String(preferred.id));
        // Auto-centang mesin lain yang berada di lokasi karyawan yang sama untuk distribusi
        const sameLocOthers = sortedDevices
          .slice(1)
          .filter(d => d.locationId && empLocationIds.has(String(d.locationId)))
          .map(d => String(d.id));
        setSelectedOtherDevices(new Set(sameLocOthers));
      } else {
        setSelectedDeviceId('');
        setSelectedOtherDevices(new Set());
      }
    }
  }, [isOpen, employee, sortedDevices, empLocationIds]);

  if (!isOpen || !employee) return null;

  const selectedDevice = sortedDevices.find(d => String(d.id) === String(selectedDeviceId));
  const empId = employee.id || employee.dbId;

  const handleStartRemoteEnroll = async () => {
    if (!selectedDeviceId) {
      setErrorMsg('Pilih mesin fingerprint target terlebih dahulu.');
      return;
    }
    setIsLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await fingerprintAPI.enrollUser(selectedDeviceId, empId, fingerId);
      setStatusMsg(res.message || 'Mesin siap! Silakan tempelkan sidik jari karyawan 3 kali di sensor.');
      setPushedOnly(false);
      setStep('scanning');
    } catch (err) {
      setErrorMsg(err.message || 'Gagal memulai remote enroll. Anda bisa menggunakan tombol "Kirim ID & Nama Saja".');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyEnroll = async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const res = await fingerprintAPI.verifyEnroll(selectedDeviceId, empId, fingerId);
      const fingerLabel = FINGER_OPTIONS.find(f => f.id === fingerId)?.name || `Jari #${fingerId}`;
      setEnrolledFingers(prev => [...prev.filter(f => f.id !== fingerId), { id: fingerId, name: fingerLabel }]);
      setStatusMsg(res.message || 'Template sidik jari berhasil disimpan ke database!');
      setStep('done');
      if (onSynced) onSynced();
    } catch (err) {
      setErrorMsg(err.message || 'Sidik jari belum terbaca di mesin. Pastikan karyawan menempelkan jari 3 kali hingga bunyi bip sukses.');
    } finally {
      setIsLoading(false);
    }
  };

  const handlePushOnly = async () => {
    if (!selectedDeviceId) {
      setErrorMsg('Pilih mesin fingerprint target terlebih dahulu.');
      return;
    }
    setIsLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await fingerprintAPI.pushUsers(selectedDeviceId, [empId]);
      setStatusMsg(res.message || `Data ${employee.name} (PIN ${employee.fingerPrintId}) berhasil dikirim ke mesin.`);
      setPushedOnly(true);
      setStep('done');
      if (onSynced) onSynced();
    } catch (err) {
      setErrorMsg(err.message || 'Gagal mengirim data karyawan ke mesin.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDistributeToOthers = async () => {
    const targetIds = Array.from(selectedOtherDevices);
    if (targetIds.length === 0) return;
    setIsLoading(true);
    setErrorMsg('');
    const results = [];
    for (const devId of targetIds) {
      const dev = sortedDevices.find(d => String(d.id) === String(devId));
      try {
        const res = await fingerprintAPI.pushUsers(devId, [empId]);
        results.push({ deviceName: dev?.name || `Mesin #${devId}`, success: true, message: res.message || 'Berhasil dikirim' });
      } catch (err) {
        results.push({ deviceName: dev?.name || `Mesin #${devId}`, success: false, message: err.message || 'Gagal terhubung' });
      }
    }
    setDistributeResults(results);
    setIsLoading(false);
    if (onSynced) onSynced();
  };

  const toggleOtherDevice = (devId) => {
    setSelectedOtherDevices(prev => {
      const next = new Set(prev);
      const k = String(devId);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 print:hidden">
      <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200" onClick={!isLoading ? onClose : undefined} />
      <div className="bg-card border border-border rounded-3xl shadow-2xl w-full max-w-lg relative z-10 overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-5 bg-secondary border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
              <Fingerprint className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-foreground">{t('employeeOnboarding.title', 'Karyawan Tersimpan — Sinkronkan ke Mesin')}</h3>
              <p className="text-[11px] text-foreground/70 mt-0.5">{t('employeeOnboarding.subtitle', 'Kirim ID & nama langsung ke mesin agar tidak perlu input manual di mesin')}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={isLoading}
            onClick={onClose}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-foreground/60 hover:text-foreground hover:bg-border transition-all cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Employee Identity Summary */}
          <div className="p-4 rounded-2xl bg-blue-50/70 border border-blue-200 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-black text-blue-950 uppercase truncate">{employee.name}</p>
              <p className="text-[11px] text-blue-700 font-semibold mt-0.5">
                NIK: <span className="font-mono">{employee.employeeCode}</span>
                {employee.department?.name ? ` · ${employee.department.name}` : ''}
              </p>
            </div>
            <div className="shrink-0 text-right bg-card px-3 py-1.5 rounded-xl border border-blue-200 shadow-2xs">
              <span className="block text-[9px] font-bold text-blue-500 uppercase tracking-wider">{t('employeeOnboarding.fingerIdLabel', 'ID Finger (No. AC)')}</span>
              <span className="text-sm font-black font-mono text-blue-700">{employee.fingerPrintId || 'Auto'}</span>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* STEP 1: SELECT MACHINE & METHOD */}
          {step === 'select' && (
            <div className="space-y-4">
              {sortedDevices.length === 0 ? (
                <div className="p-5 rounded-2xl bg-secondary border border-border text-center text-xs text-foreground/70">
                  {t('employeeOnboarding.noDeviceNotice', 'Belum ada mesin fingerprint yang terdaftar di menu Pengaturan Perangkat. Anda dapat mendaftarkan mesin terlebih dahulu lalu melakukan Push User kapan saja.')}
                </div>
              ) : (
                <>
                  <div>
                    <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1.5">
                      {t('employeeOnboarding.selectTargetDevice', 'Pilih Mesin Target Registrasi')}
                    </label>
                    <select
                      value={selectedDeviceId}
                      onChange={e => setSelectedDeviceId(e.target.value)}
                      className="w-full p-3 bg-secondary border border-border rounded-xl text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    >
                      {sortedDevices.map(d => {
                        const isSameLoc = d.locationId && empLocationIds.has(String(d.locationId));
                        return (
                          <option key={d.id} value={d.id}>
                            {d.name} ({d.ipAddress}) — {d.status || 'UNKNOWN'}{isSameLoc ? ` ★ ${t('employeeOnboarding.sameLocation', 'Sesuai Lokasi')}` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1.5">
                      {t('employeeOnboarding.selectFinger', 'Jari yang Akan Direkam (Untuk Mode Remote Enroll)')}
                    </label>
                    <select
                      value={fingerId}
                      onChange={e => setFingerId(e.target.value)}
                      className="w-full p-3 bg-secondary border border-border rounded-xl text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    >
                      {FINGER_OPTIONS.map(f => (
                        <option key={f.id} value={f.id}>
                          {f.name}{enrolledFingers.some(ef => ef.id === f.id) ? ' ✓ Sudah direkam' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={isLoading || !selectedDeviceId}
                      onClick={handleStartRemoteEnroll}
                      className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm transition-all disabled:opacity-50 cursor-pointer"
                    >
                      {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Radio className="w-4 h-4" />}
                      <span>{t('employeeOnboarding.startRemoteEnrollBtn', 'Kirim Data & Mulai Rekam Jari Sekarang')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isLoading || !selectedDeviceId}
                      onClick={handlePushOnly}
                      className="w-full py-2.5 px-4 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all disabled:opacity-50 cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>{t('employeeOnboarding.pushOnlyBtn', 'Kirim ID & Nama Saja (Rekam Jari Nanti di Mesin)')}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* STEP 2: SCANNING AT MACHINE */}
          {step === 'scanning' && (
            <div className="space-y-4 text-center py-2">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 animate-pulse">
                <Fingerprint className="w-9 h-9" />
              </div>
              <div className="space-y-1.5">
                <h4 className="font-bold text-foreground text-sm">
                  {t('employeeOnboarding.waitingScan', { device: selectedDevice?.name || t('common.machine', 'Mesin'), defaultValue: `Menunggu Scan Sidik Jari di ${selectedDevice?.name || 'Mesin'}` })}
                </h4>
                <p className="text-xs text-foreground/70 leading-relaxed max-w-sm mx-auto">
                  {statusMsg}
                </p>
                <p className="text-[11px] font-semibold text-blue-600">
                  {t('employeeOnboarding.askEmployeeScan', { name: employee.name, defaultValue: `Minta ${employee.name} menempelkan jari 3 kali di sensor mesin, lalu klik tombol Verifikasi di bawah.` })}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={handleVerifyEnroll}
                  className="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>{t('employeeOnboarding.verifyAndSaveBtn', 'Verifikasi & Simpan Template ke Database')}</span>
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => { setStep('select'); setErrorMsg(''); }}
                    className="flex-1 py-2 bg-secondary hover:bg-border text-foreground/80 rounded-xl text-xs font-bold transition-all cursor-pointer"
                  >
                    {t('employeeOnboarding.changeDeviceFinger', 'Ganti Mesin / Jari')}
                  </button>
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={handlePushOnly}
                    className="flex-1 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition-all cursor-pointer"
                  >
                    {t('employeeOnboarding.justPushUser', 'Cukup Push User Saja')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: DONE + BACKUP FINGER / DISTRIBUTE TO OTHER MACHINES */}
          {step === 'done' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <p className="font-bold">{statusMsg}</p>
                  {pushedOnly ? (
                    <p className="text-emerald-700">
                      {t('employeeOnboarding.pushReadyDesc', { device: selectedDevice?.name, pin: employee.fingerPrintId, defaultValue: `Di mesin ${selectedDevice?.name}, PIN ${employee.fingerPrintId} & nama sudah siap — karyawan tinggal langsung rekam sidik jari tanpa ketik ulang ID/nama.` })}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {enrolledFingers.map(ef => (
                        <span key={ef.id} className="px-2 py-0.5 rounded-md bg-card border border-emerald-200 text-[10px] font-bold text-emerald-700">
                          ✓ {ef.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {!pushedOnly && (
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    const nextFinger = FINGER_OPTIONS.find(f => !enrolledFingers.some(ef => ef.id === f.id));
                    if (nextFinger) setFingerId(nextFinger.id);
                    setErrorMsg('');
                    setStep('select');
                  }}
                  className="w-full py-2.5 px-4 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t('employeeOnboarding.enrollBackupFinger', 'Rekam Jari Cadangan (Disarankan Minimal 2 Jari)')}</span>
                </button>
              )}

              {/* Distribute to other machines */}
              {otherDevices.length > 0 && (
                <div className="p-4 rounded-2xl bg-secondary/60 border border-border space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                    <Share2 className="w-4 h-4 text-blue-600" />
                    <span>{t('employeeOnboarding.distributeOtherDevices', { count: otherDevices.length, defaultValue: `Sebar ke Mesin Fingerprint Lain (${otherDevices.length} tersedia)` })}</span>
                  </div>
                  <p className="text-[11px] text-foreground/70">
                    {pushedOnly
                      ? t('employeeOnboarding.distributeIdOnlyDesc', 'Kirim ID & Nama karyawan ini ke mesin lain sekaligus:')
                      : t('employeeOnboarding.distributeWithTemplateDesc', 'Kirim ID, Nama, beserta Template Sidik Jari ke mesin lain agar karyawan tidak perlu daftar ulang:')}
                  </p>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {otherDevices.map(dev => {
                      const isSameLoc = dev.locationId && empLocationIds.has(String(dev.locationId));
                      return (
                        <label key={dev.id} className="flex items-center justify-between gap-2 p-2.5 bg-card rounded-xl border border-border cursor-pointer hover:border-blue-300 transition-all">
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={selectedOtherDevices.has(String(dev.id))}
                              onChange={() => toggleOtherDevice(dev.id)}
                              className="w-4 h-4 rounded text-blue-600"
                            />
                            <Monitor className="w-3.5 h-3.5 text-foreground/50" />
                            <div>
                              <span className="text-xs font-bold text-foreground block">{dev.name}</span>
                              <span className="text-[10px] text-foreground/60">{dev.ipAddress}{isSameLoc ? ` · ${t('employeeOnboarding.sameLocation', 'Sesuai Lokasi')}` : ''}</span>
                            </div>
                          </div>
                          <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${dev.status === 'ONLINE' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'}`}>
                            {dev.status || 'OFFLINE'}
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={isLoading || selectedOtherDevices.size === 0}
                    onClick={handleDistributeToOthers}
                    className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all disabled:opacity-50 cursor-pointer"
                  >
                    {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
                    <span>{t('employeeOnboarding.distributeSelectedBtn', { count: selectedOtherDevices.size, defaultValue: `Sebar ke ${selectedOtherDevices.size} Mesin Terpilih` })}</span>
                  </button>

                  {distributeResults.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {distributeResults.map((r, i) => (
                        <div key={i} className={`text-[11px] px-3 py-1.5 rounded-lg border font-medium ${r.success ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-rose-50 border-rose-200 text-rose-700'}`}>
                          <strong>{r.deviceName}:</strong> {r.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-secondary border-t border-border flex justify-end">
          <button
            type="button"
            disabled={isLoading}
            onClick={onClose}
            className={`px-5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
              step === 'done'
                ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm'
                : 'bg-card hover:bg-border text-foreground/80 border border-border'
            }`}
          >
            {step === 'done' ? 'Selesai' : 'Lewati / Nanti Saja'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default EmployeeOnboardingDeviceModal;
