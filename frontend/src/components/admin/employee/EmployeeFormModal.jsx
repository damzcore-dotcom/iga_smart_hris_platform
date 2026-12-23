import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import CreatableSelect from 'react-select/creatable';
import Webcam from 'react-webcam';
import * as faceapi from '@vladmandic/face-api';
import { isTerminated } from '../../../utils/statusUtils';
import { 
  UserPlus, X, RefreshCw, Camera, Loader2, ScanFace, ShieldCheck, Fingerprint, Upload, Download, AlertCircle, Save
} from 'lucide-react';
import { employeeAPI, getFileUrl } from '../../../services/api';
import CCTVEnrollmentTab from '../CCTVEnrollmentTab';
import EmployeeDocumentsTab from './EmployeeDocumentsTab';
import { toJakartaDateString } from '../../../utils/dateUtils';

const toSelectOptions = (arr) => arr.map(i => {
  if (typeof i === 'object') return { label: i.name, value: i.name };
  return { label: i, value: i };
});

const customSelectStyles = {
  control: (base, state) => ({
    ...base,
    borderRadius: '0.75rem',
    backgroundColor: 'var(--sys-card)',
    border: state.isFocused ? '1px solid var(--sys-primary)' : '1px solid var(--sys-border)',
    padding: '4px',
    boxShadow: state.isFocused ? '0 0 0 2px var(--sys-primary-light)' : 'none',
    '&:hover': {
      border: state.isFocused ? '1px solid var(--sys-primary)' : '1px solid var(--sys-border)'
    }
  }),
  menu: (base) => ({
    ...base,
    backgroundColor: 'var(--sys-card)',
    borderRadius: '0.75rem',
    border: '1px solid var(--sys-border)',
    boxShadow: 'var(--sys-shadow-lg)',
    overflow: 'hidden',
    padding: '4px',
    zIndex: 50
  }),
  option: (base, state) => ({
    ...base,
    backgroundColor: state.isSelected
      ? 'var(--sys-primary)'
      : state.isFocused
        ? 'var(--sys-primary-soft)'
        : 'transparent',
    color: state.isSelected
      ? 'var(--sys-primary-foreground)'
      : state.isFocused
        ? 'var(--sys-primary-soft-text)'
        : 'var(--sys-text)',
    borderRadius: '0.5rem',
    cursor: 'pointer',
    fontSize: '14px',
    fontWeight: '500',
    padding: '10px 12px',
    '&:active': {
      backgroundColor: 'var(--sys-primary-light)'
    }
  }),
  singleValue: (base) => ({
    ...base,
    color: 'var(--sys-text)',
    fontSize: '14px',
    fontWeight: '500'
  }),
  input: (base) => ({
    ...base,
    color: 'var(--sys-text)'
  }),
  placeholder: (base) => ({
    ...base,
    color: 'var(--sys-text-muted)',
    fontSize: '14px',
    fontWeight: '500'
  }),
  dropdownIndicator: (base) => ({
    ...base,
    color: 'var(--sys-text-muted)'
  }),
  clearIndicator: (base) => ({
    ...base,
    color: 'var(--sys-text-muted)'
  }),
  indicatorSeparator: (base) => ({
    ...base,
    backgroundColor: 'var(--sys-border)'
  }),
  menuPortal: (base) => ({ ...base, zIndex: 9999 })
};

const EmployeeFormModal = ({
  isOpen,
  closeModal,
  newEmployee,
  setNewEmployee,
  onSubmit,
  isSaving,
  shifts = [],
  devices = [],
  locations = [],
  masterOptions = { grades: [], positions: [], sections: [], employmentStatuses: [], contractDurations: [], departments: [] },
  modelsLoaded = false,
  pushFingerMutation,
  pullFingerMutation,
  activeTab,
  setActiveTab
}) => {
  const { t } = useTranslation();
  const [nikError, setNikError] = useState('');
  const [fingerIdError, setFingerIdError] = useState('');
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [scanStatus, setScanStatus] = useState('ready');
  const [faceGuideStatus, setFaceGuideStatus] = useState('none');
  const [selectedDeviceForFinger, setSelectedDeviceForFinger] = useState('');

  const webcamRef = useRef(null);
  const faceGuideRef = useRef(null);
  const stableCountRef = useRef(0);
  const autoCaptureTriggeredRef = useRef(false);
  const blinkCount = 0; // Prevent reference errors, dummy blink count

  const handleNikBlur = async () => {
    const code = (newEmployee.employeeCode || '').trim();
    if (!code) {
      if (newEmployee.dbId) setNikError('NIK tidak boleh kosong.');
      else setNikError('');
      return;
    }
    
    try {
      const res = await employeeAPI.checkNikDuplicate(code, newEmployee.dbId);
      if (res.isDuplicate) {
        setNikError(`NIK ini sudah digunakan oleh ${res.usedBy || 'data lain'}. Gunakan NIK lain.`);
      } else {
        setNikError('');
      }
    } catch (err) {
      console.error('Check NIK failed', err);
    }
  };

  const handleFingerIdBlur = async () => {
    const fp = (newEmployee.fingerPrintId || '').trim();
    if (!fp) {
      setFingerIdError('');
      return;
    }
    if (fp.length > 9) {
      setFingerIdError('Maksimal 9 karakter sesuai batas protokol mesin ZKTeco.');
      return;
    }
    if (!/^[A-Za-z0-9_-]+$/.test(fp)) {
      setFingerIdError('Hanya boleh huruf/angka tanpa spasi.');
      return;
    }
    try {
      const res = await employeeAPI.checkFingerIdDuplicate(fp, newEmployee.dbId);
      if (res.validFormat === false) {
        setFingerIdError(res.message || 'Format ID Sidik Jari tidak valid.');
      } else if (res.isDuplicate) {
        setFingerIdError(`ID Sidik Jari ${fp} sudah digunakan oleh ${res.usedBy || 'karyawan lain'}.`);
      } else {
        setFingerIdError('');
      }
    } catch (err) {
      console.error('Check Finger ID failed', err);
    }
  };

  const captureFace = async () => {
    if (!webcamRef.current) return;

    setIsCapturing(true);
    setScanStatus('detecting');
    const imageSrc = webcamRef.current.getScreenshot();
    
    if (modelsLoaded) {
      try {
        const img = new Image();
        img.src = imageSrc;
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = () => reject(new Error('Image failed to load'));
        });

        const detection = await faceapi.detectSingleFace(img, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.15 })).withFaceLandmarks().withFaceDescriptor();
        if (detection) {
          setNewEmployee({...newEmployee, facePhoto: imageSrc, faceDescriptor: JSON.stringify(Array.from(detection.descriptor)), faceId: 'Enrolled' });
          alert('Wajah terdeteksi dan berhasil terdaftar!');
        } else {
          alert('Wajah tidak terdeteksi. Pastikan pencahayaan cukup dan wajah terlihat jelas.');
        }
      } catch (err) {
        console.error('Error processing face:', err);
        alert('Gagal memproses wajah.');
      } finally {
        setScanStatus('ready');
        setIsCapturing(false);
      }
    } else {
      setScanStatus('ready');
      alert('Model AI sedang dimuat. Silakan tunggu sebentar.');
      setIsCapturing(false);
    }
  };

  // Phase 5: Real-time face guide loop
  useEffect(() => {
    if (!modelsLoaded || scanStatus !== 'ready' || !isCameraActive || newEmployee.facePhoto) {
      if (faceGuideRef.current) clearInterval(faceGuideRef.current);
      faceGuideRef.current = null;
      return;
    }

    autoCaptureTriggeredRef.current = false;
    stableCountRef.current = 0;
    let isProcessing = false;

    faceGuideRef.current = setInterval(async () => {
      if (isProcessing || !webcamRef.current || autoCaptureTriggeredRef.current) return;
      isProcessing = true;
      try {
        const screenshot = webcamRef.current.getScreenshot();
        if (!screenshot) { isProcessing = false; return; }

        const img = new Image();
        img.src = screenshot;
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = () => reject(new Error('Failed to load image'));
        });

        const detection = await faceapi.detectSingleFace(img, new faceapi.TinyFaceDetectorOptions({ inputSize: 160, scoreThreshold: 0.2 }));
        
        if (detection) {
          setFaceGuideStatus('detected');
          stableCountRef.current++;
          if (stableCountRef.current >= 5 && !autoCaptureTriggeredRef.current) {
            autoCaptureTriggeredRef.current = true;
            clearInterval(faceGuideRef.current);
            faceGuideRef.current = null;
            captureFace();
          }
        } else {
          setFaceGuideStatus('not-detected');
          stableCountRef.current = 0;
        }
      } catch {
        // ignore err
      } finally {
        isProcessing = false;
      }
    }, 500);

    return () => {
      if (faceGuideRef.current) clearInterval(faceGuideRef.current);
      faceGuideRef.current = null;
    };
  }, [modelsLoaded, scanStatus, isCameraActive, newEmployee.facePhoto]);

  const closeFormModal = () => {
    if (faceGuideRef.current) clearInterval(faceGuideRef.current);
    setScanStatus('ready');
    setIsCapturing(false);
    setIsCameraActive(false);
    setFaceGuideStatus('none');
    stableCountRef.current = 0;
    autoCaptureTriggeredRef.current = false;
    setNikError('');
    setFingerIdError('');
    setActiveTab('basic');
    closeModal();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 print:hidden">
      <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-300" onClick={closeFormModal}></div>
      <div className="bg-card w-full max-w-7xl relative z-10 overflow-hidden flex flex-col max-h-[90vh] shadow-2xl animate-in zoom-in-95 duration-300 rounded-3xl">
        <div className="p-6 border-b border-border flex justify-between items-center bg-secondary">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center border border-blue-100">
              <UserPlus className="w-6 h-6 text-blue-600" />
            </div>
            <div>
              <h3 className="font-bold text-foreground text-xl tracking-tight">
                {newEmployee.dbId ? t('employeeForm.editTitle', 'Ubah Data Karyawan') : t('employeeForm.addTitle', 'Tambah Karyawan Baru')}
              </h3>
              <p className="text-xs text-foreground/70 mt-1">{t('employeeForm.subtitle', 'Lengkapi semua kolom informasi yang diperlukan')}</p>
            </div>
          </div>
          <button 
            onClick={closeFormModal} 
            className="w-10 h-10 flex items-center justify-center hover:bg-border text-foreground/70 rounded-xl transition-all"
          >
            <X className="w-5 h-5 text-foreground/70" />
          </button>
        </div>
        
        <div className="flex border-b border-border bg-card px-2 overflow-x-auto hide-scrollbar">
          {(newEmployee.dbId
            // Edit: alur logis — identitas → kerja → pribadi → keluarga → biometrik (dikelompokkan) → dokumen
            ? ['basic', 'hr', 'personal', 'family', 'bpjs', 'biometric', 'finger', 'cctv', 'documents']
            // Create: hanya tab yang fungsional sebelum disimpan (Sidik Jari/CCTV/Dokumen butuh karyawan tersimpan dulu)
            : ['basic', 'hr', 'personal', 'family', 'bpjs', 'biometric']
          ).map(tab => (
            <button 
              key={tab} 
              type="button"
              onClick={() => setActiveTab(tab)} 
              className={`px-4 xl:px-6 py-4 text-xs font-bold uppercase tracking-wider transition-all relative whitespace-nowrap ${activeTab === tab ? 'text-blue-600' : 'text-foreground/70 hover:text-foreground'}`}
            >
              {t(`employeeForm.tabs.${tab}`, tab === 'basic' ? 'Info Utama' : tab === 'biometric' ? 'Registrasi Wajah' : tab === 'cctv' ? 'Wajah CCTV' : tab === 'finger' ? 'Sidik Jari' : tab === 'hr' ? 'Informasi Kerja' : tab === 'personal' ? 'Data Pribadi' : tab === 'family' ? 'Data Keluarga' : tab === 'bpjs' ? 'BPJS' : 'Dokumen')}
              {activeTab === tab && (
                <div className="absolute bottom-0 left-4 right-4 h-0.5 bg-blue-600 rounded-t-full"></div>
              )}
            </button>
          ))}
        </div>

        <div className="p-8 overflow-y-auto flex-1 min-h-0 hide-scrollbar bg-secondary/50">
          <form id="add-emp-form" onSubmit={onSubmit} className="space-y-6">
            {activeTab === 'basic' && (
              <div className="flex flex-col lg:flex-row gap-6">
                {/* Kartu foto - kiri */}
                <div className="lg:w-52 shrink-0">
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider mb-1.5 block ml-1">{t('employeeForm.profilePhoto', 'Pas Foto (Foto Profil)')}</label>
                  <div className="bg-card border border-border rounded-2xl p-4 flex flex-col items-center gap-3 shadow-sm">
                    <div className="relative w-32 h-40 rounded-xl overflow-hidden border border-border bg-secondary flex items-center justify-center">
                      {newEmployee.profilePhoto ? (
                        <img src={getFileUrl(newEmployee.profilePhoto)} alt={t('common.preview', 'Pratinjau')} className="w-full h-full object-cover" />
                      ) : (
                        <div className="flex flex-col items-center gap-1.5 text-foreground/40">
                          <Camera className="w-8 h-8" />
                          <span className="text-[10px] font-semibold uppercase tracking-wider">{t('employeeForm.noPhoto', 'Belum ada foto')}</span>
                        </div>
                      )}
                      {newEmployee.profilePhoto && (
                        <button
                          type="button"
                          onClick={() => setNewEmployee({...newEmployee, profilePhoto: ''})}
                          className="absolute top-1.5 right-1.5 bg-rose-500 hover:bg-rose-600 text-white rounded-full p-1 transition-all shadow-md"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <label className="w-full flex items-center justify-center gap-2 px-3 py-2.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-600 rounded-xl cursor-pointer transition-all text-[10px] font-bold uppercase tracking-wider">
                      <Camera className="w-4 h-4" />
                      {newEmployee.profilePhoto ? t('employeeForm.changePhoto', 'Ganti Foto') : t('employeeForm.uploadPhoto', 'Unggah Foto')}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = (event) => {
                            const img = new Image();
                            img.onload = () => {
                              const canvas = document.createElement('canvas');
                              const MAX_WIDTH = 600;
                              const scaleSize = MAX_WIDTH / img.width;
                              canvas.width = MAX_WIDTH;
                              canvas.height = img.height * scaleSize;
                              const ctx = canvas.getContext('2d');
                              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                              const dataUrl = canvas.toDataURL('image/jpeg', 0.6);
                              setNewEmployee({...newEmployee, profilePhoto: dataUrl});
                            };
                            img.src = event.target.result;
                          };
                          reader.readAsDataURL(file);
                        }}
                      />
                    </label>
                    <span className="text-[10px] text-foreground/50">Maks 600px · JPG/PNG</span>
                  </div>
                </div>

                {/* Kolom kanan - field */}
                <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <div className="flex items-center justify-between mb-1.5 ml-1">
                    <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider block">{t('employeeForm.nikLabel', 'NIK (ID Karyawan)')}</label>
                    {newEmployee.dbId && newEmployee.originalEmployeeCode && newEmployee.employeeCode !== newEmployee.originalEmployeeCode && (
                      <span className="text-[10px] font-bold text-amber-600 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20">
                        Diubah dari {newEmployee.originalEmployeeCode}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={newEmployee.employeeCode}
                      onChange={e => { setNewEmployee({...newEmployee, employeeCode: e.target.value}); setNikError(''); }}
                      onBlur={handleNikBlur}
                      placeholder={newEmployee.dbId ? t('employeeForm.enterNewNik', 'Masukkan NIK baru') : t('employeeForm.autoIfEmpty', 'Dibuat otomatis jika kosong')}
                      className={`flex-1 border rounded-xl px-4 py-3 text-sm transition-all focus:outline-none ${
                        nikError ? 'border-rose-300 bg-rose-50 text-rose-700 focus:ring-2 focus:ring-rose-500/20' : 
                        'bg-card border-border focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20 text-foreground placeholder:text-foreground/50'
                      }`}
                    />
                    {!newEmployee.dbId && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const isBhl = newEmployee.employmentStatus === 'HARIAN' || newEmployee.salaryCategory === 'HARIAN';
                            const res = await employeeAPI.getNextNik(isBhl);
                            if (res.success) {
                              setNewEmployee({...newEmployee, employeeCode: res.nextNik});
                              setNikError('');
                            }
                          } catch (err) {
                            alert(`Gagal membuat NIK: ${err.message}`);
                          }
                        }}
                        className="bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-600 px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 shrink-0"
                      >
                        Oto
                      </button>
                    )}
                  </div>
                  {nikError ? (
                    <p className="text-[10px] text-rose-600 mt-1.5 flex items-center gap-1 font-semibold uppercase tracking-wider">
                      <AlertCircle className="w-3.5 h-3.5" /> {nikError}
                    </p>
                  ) : newEmployee.dbId ? (
                    <p className="text-[10px] text-muted-foreground mt-1 ml-1">
                      {t('employeeForm.nikLoginHint', 'Mengubah NIK akan otomatis memperbarui username login akun karyawan.')}
                    </p>
                  ) : null}
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5 ml-1">
                    <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider block">{t('employeeForm.fingerIdLabel', 'ID Sidik Jari (No. AC)')}</label>
                    {newEmployee.dbId && (newEmployee.fingerPrintId || '').trim() !== (newEmployee.originalFingerPrintId || '').trim() && (
                      <span className="text-[10px] font-bold text-amber-600 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20">
                        {t('employeeForm.changedFrom', { val: newEmployee.originalFingerPrintId || t('common.empty', 'Kosong'), defaultValue: `Diubah dari ${newEmployee.originalFingerPrintId || 'Kosong'}` })}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={newEmployee.fingerPrintId || ''}
                      onChange={e => { setNewEmployee({...newEmployee, fingerPrintId: e.target.value}); setFingerIdError(''); }}
                      onBlur={handleFingerIdBlur}
                      maxLength={9}
                      placeholder={t('employeeForm.fingerIdPlaceholder', 'Masukkan ID Perangkat (maks 9 karakter)')}
                      className={`flex-1 border rounded-xl px-4 py-3 text-sm focus:outline-none transition-all ${
                        fingerIdError
                          ? 'border-rose-300 bg-rose-50 text-rose-700 focus:ring-2 focus:ring-rose-500/20'
                          : 'bg-card border-border focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20 text-foreground placeholder:text-foreground/50'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await employeeAPI.getNextFingerId();
                          if (res.success) {
                            setNewEmployee({...newEmployee, fingerPrintId: res.nextFingerId});
                            setFingerIdError('');
                          }
                        } catch (err) {
                          alert(`Gagal membuat ID Sidik Jari: ${err.message}`);
                        }
                      }}
                      title={t('employeeForm.generateFingerIdTitle', 'Generate ID Sidik Jari berikutnya yang belum terpakai')}
                      className="bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-600 px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 shrink-0 cursor-pointer"
                    >
                      Oto
                    </button>
                  </div>
                  {fingerIdError ? (
                    <p className="text-[10px] text-rose-600 mt-1.5 flex items-center gap-1 font-semibold uppercase tracking-wider">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {fingerIdError}
                    </p>
                  ) : newEmployee.dbId && (newEmployee.fingerPrintId || '').trim() !== (newEmployee.originalFingerPrintId || '').trim() && (newEmployee.fingerPrintId || '').trim() !== '' ? (
                    <label className="mt-2 ml-1 flex items-center gap-2 text-[11px] font-medium text-foreground/80 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={newEmployee.syncToDevices !== false}
                        onChange={e => setNewEmployee({...newEmployee, syncToDevices: e.target.checked})}
                        className="w-3.5 h-3.5 rounded text-blue-600 border-border focus:ring-blue-500 cursor-pointer"
                      />
                      <span>{t('employeeForm.syncFingerIdToDevice', 'Sinkronkan perubahan Finger ID ke mesin sebelumnya (sidik jari utuh)')}</span>
                    </label>
                  ) : (
                    <p className="text-[10px] text-muted-foreground mt-1 ml-1">
                      {t('employeeForm.fingerIdHint', 'Maks 9 karakter (PIN/No. AC mesin). Otomatis dicek duplikat sebelum disimpan.')}
                    </p>
                  )}
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider mb-1.5 block ml-1">{t('employeeForm.fullName', 'Nama Lengkap')}</label>
                  <input required value={newEmployee.name} onChange={e => setNewEmployee({...newEmployee, name: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all" />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider mb-1.5 block ml-1">{t('employeeForm.emailAddress', 'Alamat Email')}</label>
                  <input required type="email" value={newEmployee.email} onChange={e => setNewEmployee({...newEmployee, email: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all" />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider mb-1.5 block ml-1">{t('attendancePage.department', 'Departemen')}</label>
                  <input 
                    list="dept-options"
                    value={newEmployee.dept || ''} 
                    onChange={(e) => setNewEmployee({...newEmployee, dept: e.target.value})}
                    placeholder={t('common.selectOrType', 'Pilih atau ketik...')}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all"
                  />
                  <datalist id="dept-options">
                    {(masterOptions.departments || []).map(opt => <option key={opt.id} value={opt.name} />)}
                  </datalist>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider mb-1.5 block ml-1">{t('attendancePage.position', 'Jabatan')}</label>
                  <input 
                    list="position-options"
                    value={newEmployee.position || ''} 
                    onChange={(e) => setNewEmployee({...newEmployee, position: e.target.value})}
                    placeholder={t('common.selectOrType', 'Pilih atau ketik...')}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all"
                  />
                  <datalist id="position-options">
                    {(masterOptions.positions || []).map(opt => <option key={opt} value={opt} />)}
                  </datalist>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider mb-1.5 block ml-1">{t('attendancePage.section', 'Bagian')}</label>
                  <input 
                    list="section-options"
                    value={newEmployee.section || ''} 
                    onChange={(e) => setNewEmployee({...newEmployee, section: e.target.value})}
                    placeholder={t('common.selectOrType', 'Pilih atau ketik...')}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all"
                  />
                  <datalist id="section-options">
                    {(masterOptions.sections || []).map(opt => <option key={opt} value={opt} />)}
                  </datalist>
                </div>
                {newEmployee.dbId && (
                  <div className="md:col-span-2">
                    <p className="text-[10px] text-foreground/50 flex items-center gap-1 ml-1">
                      <AlertCircle className="w-3 h-3 shrink-0" /> {t('employeeForm.nikFingerLockedHint', 'NIK & ID sidik jari terkunci saat edit agar tidak mengganggu pencocokan absensi.')}
                    </p>
                  </div>
                )}
                </div>
              </div>
            )}
            {activeTab === 'biometric' && (
              <div className="flex justify-center pb-8">
                <div className="w-full max-w-md space-y-6">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-bold text-blue-600 uppercase tracking-wider flex items-center gap-2">
                      <ScanFace className="w-4 h-4" /> Biometric Capture
                      {newEmployee.faceIdDisplay === 'Enrolled' && (
                        <span className="ml-2 inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 text-emerald-600 text-[9px] font-bold uppercase tracking-wider rounded-md border border-emerald-200">
                          <ShieldCheck className="w-3 h-3" /> Enrolled
                        </span>
                      )}
                    </label>
                    
                    <div>
                      {newEmployee.facePhoto ? (
                        <button type="button" onClick={() => setNewEmployee({...newEmployee, facePhoto: '', faceDescriptor: null, faceId: 'Pending'})} 
                          className="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold uppercase tracking-wider rounded-lg text-[10px] flex items-center justify-center gap-2 transition-all border border-rose-200">
                          <RefreshCw className="w-3 h-3" /> Retake
                        </button>
                      ) : !isCameraActive ? (
                        <button type="button" onClick={() => setIsCameraActive(true)} 
                          className="px-4 py-2 bg-blue-50 hover:bg-blue-100 text-blue-600 font-bold uppercase tracking-wider rounded-lg text-[10px] flex items-center justify-center gap-2 transition-all border border-blue-200 shadow-sm">
                          <Camera className="w-3 h-3" /> Start Camera
                        </button>
                      ) : (
                        <div className="flex gap-2">
                          <button type="button" onClick={() => {
                            if (faceGuideRef.current) clearInterval(faceGuideRef.current);
                            setScanStatus('ready');
                            setIsCapturing(false);
                            setIsCameraActive(false);
                            setFaceGuideStatus('none');
                            stableCountRef.current = 0;
                            autoCaptureTriggeredRef.current = false;
                          }} 
                            className="px-4 py-2 bg-card text-foreground/70 font-bold uppercase tracking-wider rounded-lg text-[10px] border border-border hover:bg-secondary transition-all">
                            Cancel
                          </button>
                          <button type="button" disabled={!modelsLoaded || isCapturing} onClick={captureFace} 
                            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold uppercase tracking-wider rounded-lg flex items-center justify-center gap-2 transition-all disabled:opacity-50 shadow-sm">
                            {isCapturing ? (
                              <><Loader2 className="w-3 h-3 animate-spin" /> Processing</>
                            ) : (
                              <><ScanFace className="w-3 h-3" /> Capture</>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  
                  <div className="relative">
                    <div className="aspect-[4/3] rounded-2xl overflow-hidden relative bg-secondary border border-border shadow-inner group/cam">
                      {newEmployee.facePhoto ? (
                        <img src={getFileUrl(newEmployee.facePhoto)} alt="Face" className="w-full h-full object-cover" />
                      ) : isCameraActive ? (
                        <>
                          <Webcam audio={false} ref={webcamRef} screenshotFormat="image/jpeg" className="w-full h-full object-cover" videoConstraints={{ facingMode: "user", width: 640, height: 480 }} />
                          {scanStatus === 'liveness' && (
                            <div className="absolute inset-0 bg-indigo-500/10 flex flex-col items-center justify-center backdrop-blur-[1px] z-20">
                               <div className="bg-indigo-600 text-white px-4 py-1.5 rounded-full text-xs font-bold shadow-lg mb-4">
                                 Blink: {blinkCount} / 2
                               </div>
                               <div className="w-16 h-16 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="absolute inset-0 flex flex-col items-center justify-center bg-secondary transition-all duration-300">
                          <div className="w-16 h-16 rounded-full bg-card flex items-center justify-center mb-4 border border-border shadow-sm group-hover/cam:scale-110 transition-transform">
                            <Camera className="w-6 h-6 text-foreground/50 group-hover/cam:text-blue-500" />
                          </div>
                          <p className="text-foreground/50 text-[10px] font-semibold uppercase tracking-wider">{t('employeeForm.cameraInactive', 'Kamera Tidak Aktif')}</p>
                        </div>
                      )}
                      
                      {/* HUD Overlay */}
                      {!newEmployee.facePhoto && isCameraActive && (
                        <div className="absolute inset-0 pointer-events-none z-10 p-4">
                          <div className={`absolute top-4 left-4 w-8 h-8 border-t-2 border-l-2 rounded-tl-xl transition-colors duration-300 ${faceGuideStatus === 'detected' ? 'border-emerald-500' : 'border-blue-500/60'}`} />
                          <div className={`absolute top-4 right-4 w-8 h-8 border-t-2 border-r-2 rounded-tr-xl transition-colors duration-300 ${faceGuideStatus === 'detected' ? 'border-emerald-500' : 'border-blue-500/60'}`} />
                          <div className={`absolute bottom-4 left-4 w-8 h-8 border-b-2 border-l-2 rounded-bl-xl transition-colors duration-300 ${faceGuideStatus === 'detected' ? 'border-emerald-500' : 'border-blue-500/60'}`} />
                          <div className={`absolute bottom-4 right-4 w-8 h-8 border-b-2 border-r-2 rounded-br-xl transition-colors duration-300 ${faceGuideStatus === 'detected' ? 'border-emerald-500' : 'border-blue-500/60'}`} />
                          
                          {/* Guide Indicator */}
                          {scanStatus === 'ready' && (
                            <>
                              <div className="absolute inset-0 flex items-center justify-center">
                                <div className={`w-48 h-48 border rounded-full transition-all duration-300 ${
                                  faceGuideStatus === 'detected' ? 'border-emerald-500/80 shadow-[0_0_15px_rgba(52,211,153,0.3)] animate-pulse' : 
                                  faceGuideStatus === 'not-detected' ? 'border-orange-500/60' : 
                                  'border-blue-400/30'
                                }`} />
                              </div>

                              {faceGuideStatus === 'detected' && (
                                <div className="absolute left-6 right-6 top-1/2 -translate-y-1/2 flex justify-center z-30">
                                  <div className="bg-emerald-500/20 backdrop-blur-md border border-emerald-500/30 text-emerald-100 font-bold uppercase tracking-widest text-[9px] px-3 py-1 rounded-full shadow-lg text-center animate-in zoom-in">
                                    Auto-capture: {stableCountRef.current}/5
                                  </div>
                                </div>
                              )}
                            </>
                          )}

                          {!isCapturing && modelsLoaded && scanStatus === 'ready' && (
                            <div className="absolute left-6 right-6 top-1/2 -translate-y-1/2 h-[1px] bg-blue-400/50 animate-[scan_3s_ease-in-out_infinite]" />
                          )}
                        </div>
                      )}
                      
                      {/* AI Processing HUD */}
                      {isCapturing && (
                        <div className="absolute inset-0 bg-blue-900/20 backdrop-blur-sm flex flex-col items-center justify-center pointer-events-none z-20">
                          <Loader2 className="w-10 h-10 text-white animate-spin mb-3" />
                          <p className="text-white text-xs font-bold uppercase tracking-wider animate-pulse">{t('employeeForm.analyzing', 'Menganalisis...')}</p>
                        </div>
                      )}
                      
                      {newEmployee.facePhoto && (
                        <div className="absolute inset-0 border-4 border-emerald-500/30 rounded-2xl z-20 pointer-events-none" />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
            {activeTab === 'cctv' && (
              <CCTVEnrollmentTab employee={newEmployee} />
            )}
            {activeTab === 'finger' && (
              <div className="flex flex-col items-center justify-center pb-8 space-y-6">
                <div className="w-full max-w-md bg-card p-6 rounded-2xl border border-border shadow-sm">
                  <div className="flex items-center gap-3 mb-6">
                    <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center">
                      <Fingerprint className="w-5 h-5"/>
                    </div>
                    <div>
                      <h4 className="font-bold text-foreground">{t('employeeForm.fingerTabTitle', 'Pendaftaran Sidik Jari')}</h4>
                      <p className="text-[10px] uppercase font-bold text-foreground/50 tracking-wider">{t('employeeForm.fingerTabSubtitle', 'Sinkronisasi dengan Mesin Absensi')}</p>
                    </div>
                  </div>

                  {!newEmployee.dbId ? (
                    <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-xl text-sm font-medium flex items-start gap-3">
                      <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                      <p>{t('employeeForm.saveEmployeeFirst', 'Silakan Simpan Karyawan terlebih dahulu sebelum mendaftarkan sidik jari ke mesin.')}</p>
                    </div>
                  ) : (
                    <div className="space-y-5">
                      <div>
                        <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1.5 ml-1">{t('employeeForm.fingerIdLabel', 'No. AC / ID Sidik Jari')}</label>
                        <div className="flex gap-2">
                          <div className="flex-1 bg-secondary border border-border px-4 py-3 rounded-xl text-foreground font-mono font-bold">
                            {newEmployee.fingerPrintId || '-'}
                          </div>
                          {!newEmployee.fingerPrintId && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const res = await employeeAPI.getNextFingerId();
                                  if (res.success) {
                                    const updatedEmployee = { ...newEmployee, fingerPrintId: res.nextFingerId };
                                    setNewEmployee(updatedEmployee);
                                    if (onSubmit) {
                                      // Call parent form onSubmit logic to update the dbId
                                    }
                                  }
                                } catch (err) {
                                  alert(`Gagal membuat ID Sidik Jari: ${err.message}`);
                                }
                              }}
                              className="bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-600 px-4 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 shrink-0"
                            >
                              {t('employeeForm.autoGenerateId', 'Buat ID Otomatis')}
                            </button>
                          )}
                        </div>
                        <p className="text-[10px] text-foreground/50 mt-1 ml-1">{t('employeeForm.fingerIdEmptyHint', 'Jika kosong, ID baru akan dibuat oleh mesin atau Anda dapat mengaturnya di Info Utama.')}</p>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider block mb-1.5 ml-1">{t('employeeForm.selectDevice', 'Pilih Mesin Absensi')}</label>
                        <select
                          value={selectedDeviceForFinger}
                          onChange={async (e) => {
                            const deviceId = e.target.value;
                            setSelectedDeviceForFinger(deviceId);
                            if (deviceId && !newEmployee.fingerPrintId) {
                              try {
                                const res = await employeeAPI.getNextFingerId();
                                if (res.success) {
                                  const updatedEmployee = { ...newEmployee, fingerPrintId: res.nextFingerId };
                                  setNewEmployee(updatedEmployee);
                                }
                              } catch (err) {
                                console.error('Failed to auto-generate Finger ID:', err);
                              }
                            }
                          }}
                          className="w-full bg-secondary border border-border rounded-xl px-4 py-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-400 appearance-none cursor-pointer"
                        >
                          <option value="">-- {t('employeeForm.selectDevice', 'Pilih Mesin')} --</option>
                          {devices.map(d => (
                            <option key={d.id} value={d.id}>{d.name} ({d.ipAddress}) {d.location?.name ? `- Lokasi: ${d.location.name}` : ''}</option>
                          ))}
                        </select>
                      </div>

                      <div className="flex gap-3 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            if(!selectedDeviceForFinger) return alert('Pilih mesin terlebih dahulu!');
                            if (pushFingerMutation) {
                              pushFingerMutation.mutate({ deviceId: selectedDeviceForFinger, employeeIds: [newEmployee.dbId] });
                            }
                          }}
                          disabled={!selectedDeviceForFinger || (pushFingerMutation && pushFingerMutation.isPending)}
                          className="flex-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs uppercase tracking-wider py-3 rounded-xl flex items-center justify-center gap-2 border border-emerald-200 transition-all disabled:opacity-50"
                        >
                          {pushFingerMutation && pushFingerMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin"/> : <Upload className="w-4 h-4"/>}
                          {t('employeeForm.pushToDevice', 'Kirim ke Mesin')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if(!selectedDeviceForFinger) return alert('Pilih mesin terlebih dahulu!');
                            if(!newEmployee.fingerPrintId) return alert('Tidak ada ID Sidik Jari. Coba Sinkronkan Pengguna dari Mesin terlebih dahulu.');
                            if (pullFingerMutation) {
                              pullFingerMutation.mutate({ deviceId: selectedDeviceForFinger, uids: [newEmployee.fingerPrintId] });
                            }
                          }}
                          disabled={!selectedDeviceForFinger || !newEmployee.fingerPrintId || (pullFingerMutation && pullFingerMutation.isPending)}
                          className="flex-1 bg-card hover:bg-secondary text-foreground font-bold text-xs uppercase tracking-wider py-3 rounded-xl flex items-center justify-center gap-2 border border-border transition-all disabled:opacity-50"
                        >
                          {pullFingerMutation && pullFingerMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin"/> : <Download className="w-4 h-4"/>}
                          {t('employeeForm.pullTemplate', 'Tarik Templat')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
            {activeTab === 'hr' && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {/* — Blok status & periode kerja: satu baris penuh agar status + tanggal mengelompok rapi — */}
                <div className="md:col-span-2 lg:col-span-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">
                    {t('attendancePage.employeeStatusLabel', 'Status Karyawan')} <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={newEmployee.employmentStatus || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const up = val.toUpperCase();
                      const wasKeluar = /KELUAR|OUT/.test((newEmployee.employmentStatus || '').toUpperCase());
                      const patch = { ...newEmployee, employmentStatus: val };
                      const isContractType = up.includes('PKWT') || up.includes('KONTRAK') || up.includes('TRAINING');
                      if (up.includes('KELUAR') || up.includes('OUT')) {
                        patch.status = 'Terminated'; // pilih Keluar → karyawan menjadi keluar
                      } else if (wasKeluar) {
                        patch.status = 'Active'; // beralih dari Keluar → aktifkan lagi
                        patch.terminationDate = '';
                        patch.terminationReason = '';
                      }
                      if (up.includes('HARIAN') || up.includes('BHL')) {
                        patch.salaryCategory = 'HARIAN';
                      } else if (isContractType || up === 'TETAP') {
                        if ((newEmployee.salaryCategory || '').toUpperCase() === 'HARIAN') patch.salaryCategory = 'UMK/UMR';
                      }
                      if (!isContractType) {
                        // Bukan kontrak/training → kosongkan tanggal akhir & durasi agar tak salah simpan
                        patch.contractEnd = '';
                        patch.contractDuration = '';
                      }
                      setNewEmployee(patch);
                    }}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all appearance-none cursor-pointer"
                  >
                    <option value="">{t('employeeForm.selectEmpStatus', 'Pilih status karyawan...')}</option>
                    <option value="TETAP">{t('employeeForm.empPermanent', 'Karyawan Tetap')}</option>
                    <option value="PKWT">{t('employeeForm.empContract', 'Karyawan Kontrak (PKWT)')}</option>
                    <option value="Training">{t('employeeForm.empTraining', 'Karyawan Training')}</option>
                    <option value="HARIAN">{t('employeeForm.empDaily', 'Karyawan Harian (BHL)')}</option>
                    {newEmployee.dbId && <option value="Keluar">{t('employeeForm.empTerminated', 'Karyawan Keluar (Out)')}</option>}
                    {newEmployee.employmentStatus && !['TETAP', 'PKWT', 'Training', 'HARIAN', 'Keluar'].includes(newEmployee.employmentStatus) && (
                      <option value={newEmployee.employmentStatus}>{newEmployee.employmentStatus} (lama)</option>
                    )}
                  </select>
                </div>
                {/* — Tanggal Masuk (selalu) — */}
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employees.table.joinDate', 'Tanggal Masuk')} <span className="text-rose-500">*</span></label>
                  <input type="date" required value={newEmployee.joinDate} onChange={e => {
                    const newJoinDate = e.target.value;
                    let newEnd = newEmployee.contractEnd;
                    const statusUpper = (newEmployee.employmentStatus || '').toUpperCase();
                    const isPkwtStatus = statusUpper.includes('PKWT') || statusUpper.includes('KONTRAK') || statusUpper.includes('TRAINING');
                    if (newJoinDate && newEmployee.contractDuration && isPkwtStatus) {
                      const start = new Date(newJoinDate);
                      if (!isNaN(start.getTime())) {
                        const match = newEmployee.contractDuration.match(/(\d+)\s*(Bulan|Month|Tahun|Year)/i);
                        if (match) {
                          const num = parseInt(match[1]);
                          const unit = match[2].toLowerCase();
                          let end = new Date(start);
                          if (unit === 'bulan' || unit === 'month') end.setMonth(end.getMonth() + num);
                          else if (unit === 'tahun' || unit === 'year') end.setFullYear(end.getFullYear() + num);
                          newEnd = toJakartaDateString(end);
                        }
                      }
                    }
                    setNewEmployee({...newEmployee, joinDate: newJoinDate, contractEnd: newEnd});
                  }} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" />
                </div>
                {/* — Durasi + Tanggal Selesai (hanya Kontrak/Training) — */}
                {((newEmployee.employmentStatus || '').toUpperCase().includes('PKWT') || (newEmployee.employmentStatus || '').toUpperCase().includes('KONTRAK') || (newEmployee.employmentStatus || '').toUpperCase().includes('TRAINING')) && (
                  <>
                    <div>
                      <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">
                        {(newEmployee.employmentStatus || '').toUpperCase().includes('TRAINING') ? t('employeeForm.trainingDuration', 'Durasi Training') : t('employeeForm.contractDuration', 'Durasi Kontrak')}
                      </label>
                      <CreatableSelect menuPortalTarget={document.body} styles={customSelectStyles} isClearable options={toSelectOptions(masterOptions.contractDurations)} value={newEmployee.contractDuration ? {label: newEmployee.contractDuration, value: newEmployee.contractDuration} : null} onChange={(val) => {
                        const duration = val ? val.value : '';
                        let newEnd = newEmployee.contractEnd;
                        if (duration && newEmployee.joinDate) {
                          const start = new Date(newEmployee.joinDate);
                          if (!isNaN(start.getTime())) {
                            const match = duration.match(/(\d+)\s*(Bulan|Month|Tahun|Year)/i);
                            if (match) {
                              const num = parseInt(match[1]);
                              const unit = match[2].toLowerCase();
                              let end = new Date(start);
                              if (unit === 'bulan' || unit === 'month') end.setMonth(end.getMonth() + num);
                              else if (unit === 'tahun' || unit === 'year') end.setFullYear(end.getFullYear() + num);
                              newEnd = toJakartaDateString(end);
                            }
                          }
                        }
                        setNewEmployee({...newEmployee, contractDuration: duration, contractEnd: newEnd});
                      }} />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">
                        {(newEmployee.employmentStatus || '').toUpperCase().includes('TRAINING') ? t('employeeForm.trainingEndDate', 'Tanggal Selesai Training') : t('employeeForm.contractEndDate', 'Tanggal Selesai Kontrak')} <span className="text-rose-500">*</span>
                      </label>
                      <input type="date" required value={newEmployee.contractEnd} onChange={e => setNewEmployee({...newEmployee, contractEnd: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" />
                    </div>
                  </>
                )}
                  </div>
                </div>
                {/* — Status keaktifan & lainnya — */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 block">{t('employeeForm.activityStatus', 'Status Keaktifan')}</label>
                  <select
                    value={
                      (newEmployee.status || '').toUpperCase() === 'TERMINATED'
                        ? 'Terminated'
                        : ((newEmployee.status || '').toUpperCase() === 'ON_LEAVE' || (newEmployee.status || '').toUpperCase() === 'ON LEAVE')
                        ? 'On Leave'
                        : (newEmployee.status || 'Active')
                    }
                    onChange={e => setNewEmployee({...newEmployee, status: e.target.value})}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all appearance-none cursor-pointer"
                  >
                    <option value="Active">{t('common.active', 'Aktif')}</option>
                    <option value="On Leave">{t('attendanceStatuses.CUTI.label', 'Cuti')}</option>
                    <option value="Terminated">{t('employeeForm.statusTerminated', 'Diberhentikan')}</option>
                  </select>
                </div>
                {((newEmployee.status || '').toUpperCase() === 'TERMINATED' || isTerminated(newEmployee)) && (
                  <>
                    <div className="space-y-1.5 animate-in fade-in duration-300">
                      <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 block">{t('employees.table.terminationDate', 'Tanggal Keluar')}</label>
                      <input 
                        type="date" 
                        value={newEmployee.terminationDate || ''} 
                        onChange={e => setNewEmployee({...newEmployee, terminationDate: e.target.value})}
                        className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all"
                      />
                    </div>
                    <div className="space-y-1.5 animate-in fade-in duration-300">
                      <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 block">{t('employees.table.terminationReason', 'Alasan Keluar')}</label>
                      <input 
                        list="termination-reasons"
                        value={newEmployee.terminationReason || ''} 
                        onChange={e => setNewEmployee({...newEmployee, terminationReason: e.target.value})}
                        placeholder={t('common.selectOrType', 'Pilih atau ketik...')}
                        className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all"
                      />
                      <datalist id="termination-reasons">
                        <option value="Resign (Mengundurkan Diri)" />
                        <option value="PHK (Pemutusan Hubungan Kerja)" />
                        <option value="Habis Kontrak (PKWT Selesai)" />
                        <option value="Selesai Masa Training" />
                        <option value="Pensiun" />
                        <option value="Mangkir / Kualifikasi Mundur" />
                      </datalist>
                    </div>
                  </>
                )}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 block">{t('exportDialog.columns.shift', 'Shift Kerja')}</label>
                  <select 
                    value={newEmployee.shiftId || ''} 
                    onChange={e => setNewEmployee({...newEmployee, shiftId: e.target.value})}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all appearance-none cursor-pointer"
                  >
                    <option value="">{t('employeeForm.selectShift', 'Pilih Shift...')}</option>
                    {shifts.map(s => <option key={s.id} value={s.id}>{s.name} [{s.startTime}-{s.endTime}]</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.grade', 'Golongan / Grade')}</label>
                  <input 
                    list="grade-options"
                    value={newEmployee.grade || ''} 
                    onChange={(e) => setNewEmployee({...newEmployee, grade: e.target.value})}
                    placeholder={t('common.selectOrType', 'Pilih atau ketik...')}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all"
                  />
                  <datalist id="grade-options">
                    {(masterOptions.grades || []).map(opt => <option key={opt} value={opt} />)}
                  </datalist>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.salaryType', 'Tipe Gaji')}</label>
                  <select 
                    value={newEmployee.salaryCategory || 'UMK/UMR'} 
                    onChange={e => setNewEmployee({...newEmployee, salaryCategory: e.target.value})} 
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all appearance-none cursor-pointer"
                  >
                    <option value="UMK/UMR">UMK / UMR</option>
                    <option value="ALL IN">ALL IN</option>
                    <option value="HARIAN">{t('employeeForm.dailyOption', 'HARIAN')}</option>
                  </select>
                </div>
                <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">NPWP</label><input value={newEmployee.npwp} onChange={e => setNewEmployee({...newEmployee, npwp: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" /></div>
                <div className="grid grid-cols-2 gap-4">
                  <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.leaveQuota', 'Kuota Cuti')}</label><input type="number" value={newEmployee.leaveQuota} onChange={e => setNewEmployee({...newEmployee, leaveQuota: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 text-foreground" /></div>
                  {!!newEmployee.dbId && (
                    <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.remainingLeave', 'Sisa Cuti')}</label><input type="number" value={newEmployee.remainingLeave} onChange={e => setNewEmployee({...newEmployee, remainingLeave: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 text-foreground" /></div>
                  )}
                </div>
                <div className="space-y-1.5 md:col-span-2 lg:col-span-3">
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 block">{t('employeeForm.branchLocationsMulti', 'Cabang / Lokasi Absensi (Multi-select)')}</label>
                  <div className="bg-secondary border border-border rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-40 overflow-y-auto">
                    {locations.map(loc => {
                      const assignedIds = (newEmployee.locationId || '').split(',').filter(Boolean);
                      const isChecked = assignedIds.includes(String(loc.id));
                      return (
                        <label key={loc.id} className="flex items-center gap-2.5 p-2 bg-card rounded-lg border border-border hover:border-blue-300 transition-all cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              let newIds = [...assignedIds];
                              if (e.target.checked) {
                                if (!newIds.includes(String(loc.id))) {
                                  newIds.push(String(loc.id));
                                }
                              } else {
                                newIds = newIds.filter(id => id !== String(loc.id));
                              }
                              setNewEmployee({ ...newEmployee, locationId: newIds.join(',') });
                            }}
                            className="w-4 h-4 rounded text-blue-600 border-border focus:ring-blue-500"
                          />
                          <span className="text-xs font-semibold text-foreground">{loc.name}</span>
                        </label>
                      );
                    })}
                    {locations.length === 0 && (
                      <span className="text-xs text-foreground/50 italic">{t('employeeForm.noLocationsConfigured', 'Belum ada lokasi kantor yang dikonfigurasi.')}</span>
                    )}
                  </div>
                </div>
              </div>
            )}
            {activeTab === 'personal' && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.idCardNo', 'Nomor KTP (ID Card)')}</label><input value={newEmployee.idNumber} onChange={e => setNewEmployee({...newEmployee, idNumber: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" /></div>
                <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.familyCardNo', 'Nomor KK (Kartu Keluarga)')}</label><input value={newEmployee.kkNumber} onChange={e => setNewEmployee({...newEmployee, kkNumber: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" /></div>
                <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employee.profilePage.birthDate', 'Tanggal Lahir')}</label><input type="date" value={newEmployee.birthDate} onChange={e => setNewEmployee({...newEmployee, birthDate: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" /></div>
                <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.birthPlace', 'Tempat Lahir')}</label><input value={newEmployee.birthPlace} onChange={e => setNewEmployee({...newEmployee, birthPlace: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" /></div>
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employee.profilePage.religion', 'Agama')}</label>
                  <select 
                    value={newEmployee.religion || ''} 
                    onChange={e => setNewEmployee({...newEmployee, religion: e.target.value})} 
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all appearance-none cursor-pointer"
                  >
                    <option value="">{t('employeeForm.selectReligion', 'Pilih Agama...')}</option>
                    {['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Konghucu'].map(rel => (
                      <option key={rel} value={rel}>{rel}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.education', 'Pendidikan')}</label>
                  <select 
                    value={newEmployee.education || ''} 
                    onChange={e => setNewEmployee({...newEmployee, education: e.target.value})} 
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all appearance-none cursor-pointer"
                  >
                    <option value="">{t('employeeForm.selectEducation', 'Pilih Pendidikan...')}</option>
                    {['SD', 'SMP', 'SMA', 'D1', 'D2', 'D3', 'S1', 'S2', 'S3'].map(edu => (
                      <option key={edu} value={edu}>{edu}</option>
                    ))}
                  </select>
                </div>
                <div className="lg:col-span-2 lg:row-span-2 flex flex-col">
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employee.profilePage.address', 'Alamat Tinggal')}</label>
                  <textarea
                    value={newEmployee.address}
                    onChange={e => setNewEmployee({...newEmployee, address: e.target.value})}
                    rows={4}
                    className="w-full flex-1 min-h-[120px] resize-y bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
                  />
                </div>
                <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.major', 'Jurusan')}</label><input value={newEmployee.major} onChange={e => setNewEmployee({...newEmployee, major: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" /></div>
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.gender', 'Jenis Kelamin')}</label>
                  <select
                    value={newEmployee.gender || ''}
                    onChange={e => setNewEmployee({...newEmployee, gender: e.target.value})}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all appearance-none cursor-pointer"
                  >
                    <option value="">{t('common.select', 'Pilih...')}</option>
                    <option value="L">{t('employeeForm.male', 'Laki-laki')}</option>
                    <option value="P">{t('employeeForm.female', 'Perempuan')}</option>
                  </select>
                </div>
              </div>
            )}
            {activeTab === 'family' && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employee.profilePage.maritalStatus', 'Status Pernikahan')}</label>
                  <select 
                    value={newEmployee.maritalStatus || ''} 
                    onChange={e => setNewEmployee({...newEmployee, maritalStatus: e.target.value})}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all appearance-none cursor-pointer"
                  >
                    <option value="">{t('attendancePage.selectStatusPlaceholder', 'Pilih Status...')}</option>
                    <option value="Menikah">{t('employee.profilePage.maritalMarried', 'Menikah')}</option>
                    <option value="Belum Menikah">{t('employee.profilePage.maritalSingle', 'Belum Menikah')}</option>
                  </select>
                </div>
                <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employee.profilePage.numberOfChildren', 'Jumlah Anak')}</label><input type="number" value={newEmployee.numberOfChildren} onChange={e => setNewEmployee({...newEmployee, numberOfChildren: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" /></div>
                <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.fatherName', 'Nama Ayah')}</label><input value={newEmployee.fatherName} onChange={e => setNewEmployee({...newEmployee, fatherName: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" /></div>
                <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.motherName', 'Nama Ibu')}</label><input value={newEmployee.motherName} onChange={e => setNewEmployee({...newEmployee, motherName: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" /></div>
                <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employee.profilePage.spouseName', 'Nama Pasangan (Suami/Istri)')}</label><input value={newEmployee.spouseName} onChange={e => setNewEmployee({...newEmployee, spouseName: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" /></div>
                <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employee.profilePage.phone', 'No. Telepon / HP')}</label><input value={newEmployee.phone} onChange={e => setNewEmployee({...newEmployee, phone: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" /></div>
                <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employee.profilePage.emergencyContact', 'Kontak Darurat')}</label><input value={newEmployee.emergencyContact} onChange={e => setNewEmployee({...newEmployee, emergencyContact: e.target.value})} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" /></div>
                <div className="lg:col-span-3"><div className="border-t border-border pt-4 mb-2"><p className="text-[10px] font-bold text-blue-600 uppercase tracking-widest">💳 {t('employeeForm.bankInfo', 'Informasi Bank')}</p></div></div>
                <div>
                  <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.bankName', 'Nama Bank')}</label>
                  <select
                    value={newEmployee.bankName || ''}
                    onChange={e => setNewEmployee({...newEmployee, bankName: e.target.value})}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all appearance-none cursor-pointer"
                  >
                    <option value="">{t('employeeForm.selectBank', 'Pilih Bank...')}</option>
                    {['BCA', 'BRI', 'BNI', 'Mandiri', 'BTN', 'CIMB Niaga', 'Danamon', 'Permata', 'BSI', 'Lainnya'].map(b => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>
                <div><label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.bankAccountNo', 'Nomor Rekening')}</label><input value={newEmployee.bankAccountNumber || ''} onChange={e => setNewEmployee({...newEmployee, bankAccountNumber: e.target.value})} placeholder="1234567890" className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" /></div>
              </div>
            )}
            {activeTab === 'bpjs' && (
              <div className="space-y-6">
                <div className="bg-card border border-border rounded-2xl p-6 shadow-sm">
                  <div className="flex items-center gap-2 mb-4">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <h4 className="text-xs font-bold text-foreground uppercase tracking-widest">{t('employeeForm.bpjsHealth', 'BPJS Kesehatan')}</h4>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div>
                      <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.bpjsHealthNo', 'Nomor Kartu BPJS Kesehatan')}</label>
                      <input value={newEmployee.bpjsKesehatan || ''} onChange={e => setNewEmployee({...newEmployee, bpjsKesehatan: e.target.value})} placeholder="0001234567890" className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.bpjsClinic', 'Faskes / Klinik Tujuan')}</label>
                      <input value={newEmployee.bpjsKesehatanFaskes || ''} onChange={e => setNewEmployee({...newEmployee, bpjsKesehatanFaskes: e.target.value})} placeholder={t('employeeForm.bpjsClinicPlaceholder', 'Contoh: Klinik Sehat Sentosa')} className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" />
                      <p className="text-[10px] text-foreground/50 mt-1.5 ml-1">{t('employeeForm.bpjsClinicHint', 'Nama klinik / faskes tingkat 1 yang terdaftar di kartu BPJS Kesehatan.')}</p>
                    </div>
                  </div>
                </div>
                <div className="bg-card border border-border rounded-2xl p-6 shadow-sm">
                  <div className="flex items-center gap-2 mb-4">
                    <ShieldCheck className="w-4 h-4 text-blue-600" />
                    <h4 className="text-xs font-bold text-foreground uppercase tracking-widest">{t('employeeForm.bpjsEmployment', 'BPJS Ketenagakerjaan')}</h4>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div>
                      <label className="text-[10px] font-semibold text-foreground/70 uppercase tracking-wider ml-1 mb-1.5 block">{t('employeeForm.bpjsEmploymentNo', 'Nomor Kartu BPJS Ketenagakerjaan')}</label>
                      <input value={newEmployee.bpjsTk || ''} onChange={e => setNewEmployee({...newEmployee, bpjsTk: e.target.value})} placeholder="1234567890" className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400" />
                    </div>
                  </div>
                </div>
              </div>
            )}
            {activeTab === 'documents' && (
              <EmployeeDocumentsTab employeeId={newEmployee.dbId} />
            )}
          </form>
        </div>
        <div className="p-6 border-t border-border flex justify-end gap-3 bg-secondary">
          <button onClick={closeFormModal} className="px-6 py-2.5 rounded-xl font-bold text-sm text-foreground/70 hover:text-foreground hover:bg-border transition-all">{t('common.cancel', 'Batal')}</button>
          <button 
            type="submit" 
            form="add-emp-form" 
            disabled={!!nikError || isSaving}
            className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 shadow-sm transition-all disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4"/>} 
            {t('employeeForm.saveEmployee', 'Simpan Karyawan')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default EmployeeFormModal;
