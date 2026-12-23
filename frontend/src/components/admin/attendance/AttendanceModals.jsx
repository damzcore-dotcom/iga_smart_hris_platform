import { useTranslation } from 'react-i18next';
import {
  FileSpreadsheet, Scan, Calendar, Upload, X, CheckCircle2,
  AlertCircle, XCircle, RefreshCw, Loader2, Edit2, Printer,
  Search, Filter, ShieldCheck, Camera, MapPin, ExternalLink
} from 'lucide-react';

// Tingkat kualitas match wajah CCTV — selaras dengan level confidence di AI Engine
// (ai_bridge/attendance/recorder.py): >=0.75 Tinggi, >=0.60 Sedang, selebihnya Rendah.
// Skor CCTV yang wajar berada di kisaran 0.55–0.80; 90%+ praktis tidak tercapai untuk
// kondisi lapangan (wajah miring, grayscale, jarak), jadi skor rendah itu normal.
const getMatchTier = (similarity) => {
  const pct = Math.round((similarity || 0) * 100);
  if (similarity >= 0.75) {
    return {
      key: 'HIGH', pct, label: 'Kecocokan Tinggi',
      badgeText: 'text-emerald-400', badgeIcon: 'text-emerald-400',
      panel: 'bg-emerald-50 border-emerald-200 text-emerald-800',
      advice: 'Kualitas pengenalan sangat baik.'
    };
  }
  if (similarity >= 0.60) {
    return {
      key: 'MEDIUM', pct, label: 'Kecocokan Sedang',
      badgeText: 'text-amber-300', badgeIcon: 'text-amber-300',
      panel: 'bg-amber-50 border-amber-200 text-amber-800',
      advice: 'Kualitas cukup. Skor sedang wajar untuk kondisi CCTV.'
    };
  }
  return {
    key: 'LOW', pct, label: 'Kecocokan Rendah',
    badgeText: 'text-rose-300', badgeIcon: 'text-rose-300',
    panel: 'bg-rose-50 border-rose-200 text-rose-800',
    advice: 'Skor rendah lazim untuk wajah miring/menunduk, cahaya redup, atau jarak jauh. Jika karyawan ini sering berskor rendah, lakukan Enroll Ulang dari feed CCTV (menu Pendaftaran CCTV) agar sampel wajah sesuai kondisi kamera.'
  };
};

const translateStatus = (status, lang) => {
  const isIndo = lang.startsWith('id');
  const isKo = lang.startsWith('ko');
  const isZh = lang.startsWith('zh');
  
  const normalized = (status || '').toUpperCase();
  
  const map = {
    'PRESENT': isIndo ? 'Hadir' : isKo ? '출석' : isZh ? '出勤' : 'Present',
    'HADIR': isIndo ? 'Hadir' : isKo ? '출석' : isZh ? '出勤' : 'Present',
    'LATE': isIndo ? 'Terlambat' : isKo ? '지각' : isZh ? '迟到' : 'Late',
    'TERLAMBAT': isIndo ? 'Terlambat' : isKo ? '지각' : isZh ? '迟到' : 'Late',
    'MANGKIR': isIndo ? 'Mangkir' : isKo ? '무단결근' : isZh ? '旷工' : 'Unexcused',
    'MISSING': isIndo ? 'Mangkir' : isKo ? '무단결근' : isZh ? '旷工' : 'Unexcused',
    'HOLIDAY': isIndo ? 'Libur' : isKo ? '공휴일' : isZh ? '节假日' : 'Holiday',
    'LIBUR': isIndo ? 'Libur' : isKo ? '공휴일' : isZh ? '节假日' : 'Holiday',
    'CUTI': isIndo ? 'Cuti' : isKo ? '휴가' : isZh ? '请假' : 'Leave',
    'LEAVE': isIndo ? 'Cuti' : isKo ? '휴가' : isZh ? '请假' : 'Leave',
    'SAKIT': isIndo ? 'Sakit' : isKo ? '병가' : isZh ? '病假' : 'Medical',
    'MEDICAL': isIndo ? 'Sakit' : isKo ? '병가' : isZh ? '病假' : 'Medical',
    'IZIN': isIndo ? 'Izin' : isKo ? '외출/조퇴' : isZh ? '事假' : 'Permit',
    'PERMIT': isIndo ? 'Izin' : isKo ? '외출/조퇴' : isZh ? '事假' : 'Permit',
    'ABSENT': isIndo ? 'Alpa' : isKo ? '결근' : isZh ? '缺勤' : 'Absent',
    'ALPA': isIndo ? 'Alpa' : isKo ? '결근' : isZh ? '缺勤' : 'Absent',
    'ALPHA': isIndo ? 'Alpa' : isKo ? '결근' : isZh ? '缺勤' : 'Absent',
    'EARLY_DEPARTURE': isIndo ? 'Pulang Cepat' : isKo ? '조기 퇴근' : isZh ? '早退' : 'Early Departure',
    'PULANG CEPAT': isIndo ? 'Pulang Cepat' : isKo ? '조기 퇴근' : isZh ? '早退' : 'Early Departure',
  };
  
  return map[normalized] || status;
};

const AttendanceModals = ({
  // Import Modal States & Handlers
  isImportOpen,
  setImportOpen,
  handleImport,
  isUploading,
  importProgress,
  importResult,
  setImportResult,

  // Recalc Modal States & Handlers
  isRecalcOpen,
  setRecalcOpen,
  recalcRange,
  setRecalcRange,
  isRecalculating,
  handleRecalculate,

  // Swap Modal States & Handlers
  isSwapOpen,
  setSwapOpen,
  swapRange,
  setSwapRange,
  handleSwapDays,

  // Correction Modal States & Handlers
  correctionModal,
  setCorrectionModal,
  handleCorrectionSubmit,
  isCorrecting,

  // Report Modal States & Handlers
  isReportOpen,
  setReportOpen,
  selectedMonth,
  setSelectedMonth,
  reportSearch,
  setReportSearch,
  reportDept,
  setReportDept,
  reportEmployees,
  handlePrintAllReports,
  handlePrintReport,

  // Photo Modal States & Handlers
  photoModal,
  setPhotoModal,
  getFileUrl
}) => {
  const { t, i18n } = useTranslation();

  return (
    <>
      {/* 1. Terminal Sync Modal / Excel Import */}
      {isImportOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 print:hidden animate-in fade-in duration-200">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => !isUploading && setImportOpen(false)} />
          
          <div className="bg-card w-full max-w-xl relative z-10 overflow-hidden shadow-2xl rounded-3xl animate-in zoom-in-95 duration-200">
            <div className="px-8 py-6 bg-secondary border-b border-border flex justify-between items-center">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center border border-blue-100 shadow-sm">
                  <FileSpreadsheet className="w-6 h-6 text-blue-600" />
                </div>
                <div>
                  <h3 className="font-bold text-foreground text-lg tracking-tight">{t('attendanceModals.import.title', 'Sinkronisasi Mesin')}</h3>
                  <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-wider mt-0.5">{t('attendanceModals.import.subtitle', 'Impor Data Biometrik')}</p>
                </div>
              </div>
              <button onClick={() => !isUploading && setImportOpen(false)} className="w-10 h-10 flex items-center justify-center hover:bg-border rounded-xl transition-all">
                <X className="w-5 h-5 text-foreground/70" />
              </button>
            </div>

            <div className="p-8">
              {!importResult && !isUploading ? (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-secondary p-5 rounded-2xl border border-border group hover:border-blue-300 transition-all">
                      <Scan className="w-5 h-5 text-blue-600 mb-3" />
                      <p className="text-[9px] font-bold text-foreground/70 uppercase tracking-widest mb-1">{t('attendanceModals.import.architecture', 'Arsitektur')}</p>
                      <p className="text-[10px] text-foreground font-bold uppercase tracking-tighter">NIK_PROTOCOL_V2</p>
                    </div>
                    <div className="bg-secondary p-5 rounded-2xl border border-border group hover:border-emerald-300 transition-all">
                      <Calendar className="w-5 h-5 text-emerald-600 mb-3" />
                      <p className="text-[9px] font-bold text-foreground/70 uppercase tracking-widest mb-1">{t('attendancePage.filterTimeRange', 'Rentang Waktu')}</p>
                      <p className="text-[10px] text-foreground font-bold uppercase tracking-tighter">MULTI_VECTOR_SYNC</p>
                    </div>
                  </div>

                  <label className="group block relative cursor-pointer">
                    <input type="file" className="hidden" accept=".xlsx,.xls,.csv" onChange={handleImport} />
                    <div className="border-2 border-dashed border-border rounded-3xl p-12 flex flex-col items-center transition-all group-hover:border-blue-400 group-hover:bg-blue-50/50">
                      <div className="w-16 h-16 bg-card rounded-2xl shadow-sm border border-border flex items-center justify-center mb-6 transition-all group-hover:scale-110 group-hover:border-blue-200">
                        <Upload className="w-8 h-8 text-foreground/50 group-hover:text-blue-600" />
                      </div>
                      <h4 className="font-bold text-foreground uppercase tracking-wider text-sm">{t('attendanceModals.import.uploadTitle', 'Unggah File Absensi')}</h4>
                      <p className="text-[10px] text-foreground/70 mt-2 font-bold uppercase tracking-wider">Format: XLSX, XLS, CSV</p>
                      <div className="mt-8 px-8 py-3 bg-secondary group-hover:bg-blue-600 text-foreground/80 group-hover:text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all">
                        {t('attendanceModals.import.chooseFile', 'PILIH FILE ABSENSI')}
                      </div>
                    </div>
                  </label>
                </div>
              ) : isUploading ? (
                <div className="py-12 flex flex-col items-center justify-center">
                  <div className="relative mb-8">
                    <div className="w-24 h-24 border-4 border-border rounded-full" />
                    <div className="w-24 h-24 border-4 border-blue-600 border-t-transparent rounded-full animate-spin absolute inset-0 shadow-[0_0_20px_rgba(37,99,235,0.2)]" />
                    <div className="absolute inset-0 flex items-center justify-center text-blue-600 font-bold text-lg">
                      {importProgress.percent}%
                    </div>
                  </div>
                  
                  <div className="w-full max-w-sm space-y-4">
                    <div className="h-2 w-full bg-secondary rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-blue-600 transition-all duration-500 ease-out shadow-[0_0_10px_rgba(37,99,235,0.3)]" 
                        style={{ width: `${importProgress.percent}%` }}
                      />
                    </div>
                    
                    <div className="text-center">
                      <h4 className="font-bold text-foreground uppercase tracking-wider text-sm">
                        {importProgress.phase === 'saving' ? t('attendanceModals.import.phaseSaving', 'Menyimpan ke Database') : 
                         importProgress.phase === 'parsing' ? t('attendanceModals.import.phaseParsing', 'Membaca Data') :
                         importProgress.phase === 'matching' ? t('attendanceModals.import.phaseMatching', 'Mencocokkan Karyawan') :
                         t('attendanceModals.import.phaseProcessing', 'Memproses Data')}
                      </h4>
                      <p className="text-[10px] text-foreground/70 font-bold uppercase mt-2 tracking-widest animate-pulse">
                        {importProgress.detail || t('common.processing', 'Sedang memproses...')}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-6 animate-in fade-in zoom-in-95 duration-200">
                  <div className={`p-6 rounded-2xl flex items-center gap-6 border ${importResult.success ? 'bg-emerald-50 border-emerald-100' : 'bg-rose-50 border-rose-100'}`}>
                    <div className={`w-14 h-14 rounded-xl flex items-center justify-center shadow-sm shrink-0 ${importResult.success ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}>
                      {importResult.success ? <CheckCircle2 className="w-6 h-6" /> : <AlertCircle className="w-6 h-6" />}
                    </div>
                    <div>
                      <h4 className="font-bold text-foreground text-lg tracking-tight">{importResult.success ? t('attendanceModals.import.done', 'Import Selesai') : t('attendanceModals.import.failed', 'Import Gagal')}</h4>
                      <p className="text-[11px] text-foreground/80 font-medium mt-1 leading-relaxed">{importResult.message}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { label: t('attendanceModals.import.totalRows', 'Total Baris Excel'), val: importResult.data?.totalRows, color: 'text-blue-600' },
                      { label: t('attendanceModals.import.processed', 'Berhasil Diproses'), val: importResult.data?.imported, color: 'text-emerald-600' },
                      { label: t('attendanceModals.import.notFound', 'Tidak Ditemukan'), val: importResult.data?.unmatchedCount || 0, color: 'text-rose-600' },
                    ].map((m, i) => (
                      <div key={i} className="bg-card p-5 rounded-2xl border border-border flex flex-col items-center shadow-sm">
                        <span className="text-[9px] font-bold text-foreground/70 uppercase tracking-wider mb-2">{m.label}</span>
                        <span className={`text-3xl font-bold tracking-tight ${m.color}`}>{m.val || 0}</span>
                      </div>
                    ))}
                  </div>

                  {/* Unmatched Employees List */}
                  {importResult.data?.unmatched?.length > 0 && (
                    <div className="bg-rose-50 border border-rose-200 rounded-2xl overflow-hidden">
                      <div className="px-5 py-3 bg-rose-100/50 border-b border-rose-200 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600" />
                        <span className="text-[10px] font-bold text-rose-700 uppercase tracking-widest">
                          {t('attendanceModals.import.unmatchedTitle', { count: importResult.data.unmatched.length, defaultValue: `Karyawan Tidak Ditemukan di Sistem (${importResult.data.unmatched.length})` })}
                        </span>
                      </div>
                      <div className="p-4 max-h-48 overflow-y-auto space-y-1.5">
                        {importResult.data.unmatched.map((name, idx) => (
                          <div key={idx} className="flex items-center gap-2 px-3 py-2 bg-card rounded-lg border border-rose-100">
                            <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                            <span className="text-xs font-semibold text-foreground">{name}</span>
                          </div>
                        ))}
                      </div>
                      <div className="px-5 py-3 bg-rose-100/30 border-t border-rose-200">
                        <p className="text-[9px] text-rose-600 font-bold uppercase tracking-wider">
                          {t('attendanceModals.import.unmatchedHint', 'Pastikan nama dan NIK karyawan di atas sudah terdaftar di menu Karyawan sebelum import ulang.')}
                        </p>
                      </div>
                    </div>
                  )}

                  <button 
                    type="button"
                    onClick={() => setImportResult(null)}
                    className="w-full py-4 bg-secondary hover:bg-border text-foreground rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all"
                  >
                    {t('common.close', 'TUTUP')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Audit Reconstruction Modal */}
      {isRecalcOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 print:hidden animate-in fade-in duration-200">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => !isRecalculating && setRecalcOpen(false)} />
          <div className="bg-card w-full max-w-md relative z-10 overflow-hidden shadow-2xl rounded-3xl animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-border flex justify-between items-center bg-secondary">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center border border-blue-100 shadow-sm">
                  <RefreshCw className={`w-5 h-5 text-blue-600 ${isRecalculating ? 'animate-spin' : ''}`} />
                </div>
                <h3 className="font-bold text-foreground text-lg tracking-tight">{t('attendanceModals.recalc.title', 'Audit Absensi')}</h3>
              </div>
              <button onClick={() => !isRecalculating && setRecalcOpen(false)} className="w-10 h-10 flex items-center justify-center hover:bg-border rounded-xl transition-all">
                <X className="w-5 h-5 text-foreground/70" />
              </button>
            </div>
            
            <div className="p-8 space-y-6">
              <div className="bg-blue-50 border border-blue-100 p-5 rounded-2xl flex gap-4">
                <AlertCircle className="w-5 h-5 text-blue-600 shrink-0" />
                <p className="text-[10px] text-blue-800 leading-relaxed font-bold uppercase tracking-wider">
                  {t('attendanceModals.recalc.warning', 'Peringatan: Protokol ini akan menghitung ulang status dan keterlambatan jam masuk berdasarkan parameter shift yang ditentukan.')}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-5">
                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('leave.startDate', 'Tanggal Mulai')}</label>
                  <input 
                    type="date" 
                    value={recalcRange.start}
                    onChange={(e) => setRecalcRange({...recalcRange, start: e.target.value})}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm font-semibold text-foreground focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all appearance-none"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('leave.endDate', 'Tanggal Selesai')}</label>
                  <input 
                    type="date" 
                    value={recalcRange.end}
                    onChange={(e) => setRecalcRange({...recalcRange, end: e.target.value})}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm font-semibold text-foreground focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all appearance-none"
                  />
                </div>
              </div>
            </div>

            <div className="p-6 bg-secondary border-t border-border flex gap-3">
              <button type="button" onClick={() => setRecalcOpen(false)} className="flex-1 py-3 text-xs font-bold text-foreground/70 hover:text-foreground hover:bg-border rounded-xl uppercase tracking-wider transition-all">{t('common.cancel', 'Batal')}</button>
              <button 
                type="button"
                disabled={isRecalculating}
                onClick={handleRecalculate}
                className="flex-[2] py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider shadow-sm disabled:opacity-50 transition-all"
              >
                {isRecalculating ? <Loader2 className="w-4 h-4 animate-spin inline mr-2" /> : t('attendanceModals.recalc.runBtn', 'Jalankan Audit')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Swap Attendance Modal */}
      {isSwapOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 print:hidden animate-in fade-in duration-200">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => !isRecalculating && setSwapOpen(false)} />
          <div className="bg-card w-full max-w-md relative z-10 overflow-hidden shadow-2xl rounded-3xl animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-border flex justify-between items-center bg-secondary">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-indigo-50 rounded-xl flex items-center justify-center border border-indigo-100 shadow-sm">
                  <RefreshCw className={`w-5 h-5 text-indigo-600 ${isRecalculating ? 'animate-spin' : 'rotate-90'}`} />
                </div>
                <div>
                  <h3 className="font-bold text-foreground text-lg tracking-tight">{t('attendanceModals.swap.title', 'Geser Data Absensi')}</h3>
                  <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-wider mt-0.5">{t('attendanceModals.swap.subtitle', 'Tukar Hari Otomatis')}</p>
                </div>
              </div>
              <button onClick={() => !isRecalculating && setSwapOpen(false)} className="w-10 h-10 flex items-center justify-center hover:bg-border rounded-xl transition-all">
                <X className="w-5 h-5 text-foreground/70" />
              </button>
            </div>
            
            <div className="p-8 space-y-6">
              <div className="bg-amber-50 border border-amber-100 p-5 rounded-2xl flex gap-4">
                <AlertCircle className="w-6 h-6 text-amber-600 shrink-0" />
                <p className="text-[10px] text-amber-800 leading-relaxed font-bold uppercase tracking-wider">
                  {t('attendanceModals.swap.warning', 'Fitur ini akan secara massal memindahkan jam absensi fisik seluruh karyawan dari Tanggal Sumber ke Tanggal Tujuan (untuk Tukar Hari).')}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-5 relative">
                <div className="space-y-2 relative z-10">
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('attendanceModals.swap.sourceDate', 'Tanggal Sumber (Ada Data Fisik)')}</label>
                  <input 
                    type="date" 
                    value={swapRange.sourceDate}
                    onChange={(e) => setSwapRange({...swapRange, sourceDate: e.target.value})}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm font-semibold text-foreground focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all appearance-none"
                  />
                  <p className="text-[9px] font-bold text-foreground/50 mt-1 uppercase tracking-wider">{t('attendanceModals.swap.sourceHint', 'Contoh: 17 Agustus (Karyawan masuk & scan mesin)')}</p>
                </div>
                
                <div className="absolute left-8 top-1/2 -translate-y-1/2 w-0.5 h-16 bg-border z-0 border-l border-dashed border-border" />

                <div className="space-y-2 relative z-10">
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider ml-1">{t('attendanceModals.swap.targetDate', 'Tanggal Tujuan (Data Akan Dipindah)')}</label>
                  <input 
                    type="date" 
                    value={swapRange.targetDate}
                    onChange={(e) => setSwapRange({...swapRange, targetDate: e.target.value})}
                    className="w-full bg-card border border-border rounded-xl px-4 py-3 text-sm font-semibold text-foreground focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all appearance-none"
                  />
                  <p className="text-[9px] font-bold text-foreground/50 mt-1 uppercase tracking-wider">{t('attendanceModals.swap.targetHint', 'Contoh: 18 Agustus (Hari pengganti, mesin kosong)')}</p>
                </div>
              </div>
            </div>

            <div className="p-6 bg-secondary border-t border-border flex gap-3">
              <button type="button" onClick={() => setSwapOpen(false)} className="flex-1 py-3 text-xs font-bold text-foreground/70 hover:text-foreground hover:bg-border rounded-xl uppercase tracking-wider transition-all">{t('common.cancel', 'Batal')}</button>
              <button 
                type="button"
                disabled={isRecalculating}
                onClick={handleSwapDays}
                className="flex-[2] py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider shadow-sm disabled:opacity-50 transition-all"
              >
                {isRecalculating ? <Loader2 className="w-4 h-4 animate-spin inline mr-2" /> : t('attendanceModals.swap.moveBtn', 'Mulai Pindahkan')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Correction Modal */}
      {correctionModal.isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 print:hidden animate-in fade-in duration-200">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => !isCorrecting && setCorrectionModal(prev => ({ ...prev, isOpen: false }))} />
          
          <div className="bg-card w-full max-w-md relative z-10 overflow-hidden shadow-2xl rounded-3xl">
            <div className="px-8 py-6 bg-secondary border-b border-border flex justify-between items-center">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-amber-50 rounded-xl flex items-center justify-center border border-amber-100 shadow-sm">
                  <Edit2 className="w-6 h-6 text-amber-600" />
                </div>
                <div>
                  <h3 className="font-bold text-foreground text-lg tracking-tight">{t('attendancePage.correctAttendance', 'Koreksi Absensi')}</h3>
                  <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-wider mt-0.5">{correctionModal.employeeName}</p>
                </div>
              </div>
              <button type="button" onClick={() => !isCorrecting && setCorrectionModal(prev => ({ ...prev, isOpen: false }))} className="w-10 h-10 flex items-center justify-center hover:bg-border rounded-xl transition-all">
                <X className="w-5 h-5 text-foreground/70" />
              </button>
            </div>

            <div className="p-8">
              <form onSubmit={handleCorrectionSubmit} className="space-y-6">
                <div>
                  <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-widest mb-2">{t('attendanceModals.correction.currentStatus', 'Status Saat Ini')}</label>
                  <div className="px-4 py-3 bg-secondary border border-border rounded-xl text-sm font-semibold text-foreground">
                    {translateStatus(correctionModal.currentStatus, i18n.language) || correctionModal.currentStatus}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-widest mb-2">{t('attendanceModals.correction.newStatus', 'Pilih Status Baru')}</label>
                  <select
                    value={correctionModal.newStatus}
                    onChange={(e) => setCorrectionModal(prev => ({ ...prev, newStatus: e.target.value }))}
                    className="w-full px-4 py-3 rounded-xl border border-border bg-card focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm font-bold text-foreground outline-none transition-all"
                    required
                  >
                    <option value="PRESENT">{t('attendanceModals.correction.optPresent', 'Hadir (Manual)')}</option>
                    <option value="CUTI">{t('attendanceStatuses.CUTI.label', 'Cuti')}</option>
                    <option value="SAKIT">{t('attendanceStatuses.SAKIT.label', 'Sakit')}</option>
                    <option value="IZIN">{t('attendanceStatuses.IZIN.label', 'Izin')}</option>
                    <option value="ABSENT">{t('attendanceStatuses.ALPA.label', 'Alpa')}</option>
                    <option value="MANGKIR">{t('attendanceStatuses.TIDAK_LENGKAP.filterLabel', 'Tidak Lengkap (Kurang Finger)')}</option>
                    <option value="HOLIDAY">{t('attendanceStatuses.LIBUR.label', 'Libur')}</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-widest mb-2">{t('attendanceModals.correction.manualIn', 'Jam Masuk (Manual)')}</label>
                    <input
                      type="time"
                      value={correctionModal.checkInTime}
                      onChange={(e) => setCorrectionModal(prev => ({ ...prev, checkInTime: e.target.value }))}
                      className="w-full px-4 py-3 rounded-xl border border-border bg-card focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm font-bold text-foreground outline-none transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-widest mb-2">{t('attendanceModals.correction.manualOut', 'Jam Keluar (Manual)')}</label>
                    <input
                      type="time"
                      value={correctionModal.checkOutTime}
                      onChange={(e) => setCorrectionModal(prev => ({ ...prev, checkOutTime: e.target.value }))}
                      className="w-full px-4 py-3 rounded-xl border border-border bg-card focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm font-bold text-foreground outline-none transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-widest mb-2">{t('attendanceModals.correction.lateWaiver', 'Pemutihan Terlambat (Menit)')}</label>
                    <input
                      type="number"
                      min="0"
                      value={correctionModal.lateMinutes}
                      onChange={(e) => setCorrectionModal(prev => ({ ...prev, lateMinutes: parseInt(e.target.value) || 0 }))}
                      className="w-full px-4 py-3 rounded-xl border border-border bg-card focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm font-bold text-foreground outline-none transition-all"
                      placeholder="0"
                    />
                     <p className="text-[9px] text-foreground/50 mt-1">{t('attendanceModals.correction.lateWaiverHint', 'Ubah ke 0 untuk menghapus denda terlambat HRD.')}</p>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-widest mb-2">{t('attendanceModals.correction.manualOvertime', 'Jam Lembur Manual')}</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={correctionModal.overtimeHours}
                      onChange={(e) => setCorrectionModal(prev => ({ ...prev, overtimeHours: parseFloat(e.target.value) || 0 }))}
                      className="w-full px-4 py-3 rounded-xl border border-border bg-card focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm font-bold text-foreground outline-none transition-all"
                      placeholder="2.5"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-widest mb-2">{t('attendanceModals.correction.uploadForm', 'Upload Form Koreksi / SPV (Opsional)')}</label>
                  <label className="flex items-center gap-3 px-4 py-3 border-2 border-dashed border-border bg-secondary rounded-xl cursor-pointer hover:border-blue-400 hover:bg-blue-50 transition-all">
                    <Upload className="w-5 h-5 text-foreground/50" />
                    <span className="text-xs font-bold text-foreground/80">
                      {correctionModal.attachment ? t('attendanceModals.correction.docAttached', 'Dokumen Terlampir') : t('attendanceModals.correction.chooseImage', 'Pilih File Gambar...')}
                    </span>
                    <input 
                       type="file" 
                       accept="image/*" 
                       className="hidden" 
                       onChange={(e) => {
                         const file = e.target.files[0];
                         if (file) {
                           const reader = new FileReader();
                           reader.onloadend = () => setCorrectionModal(prev => ({ ...prev, attachment: reader.result }));
                           reader.readAsDataURL(file);
                         }
                       }} 
                     />
                  </label>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-foreground/70 uppercase tracking-widest mb-2">{t('attendanceModals.correction.notesOptional', 'Keterangan / Alasan (Opsional)')}</label>
                  <textarea
                    value={correctionModal.notes}
                    onChange={(e) => setCorrectionModal(prev => ({ ...prev, notes: e.target.value }))}
                    className="w-full px-4 py-3 rounded-xl border border-border bg-card focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm font-medium text-foreground outline-none transition-all resize-none h-24"
                    placeholder={t('attendanceModals.correction.notesPlaceholder', 'Masukkan alasan koreksi status...')}
                  />
                </div>

                <div className="pt-2 flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setCorrectionModal(prev => ({ ...prev, isOpen: false }))}
                    className="px-5 py-2.5 rounded-xl font-bold text-foreground/80 hover:bg-secondary transition-all text-xs uppercase tracking-wider"
                    disabled={isCorrecting}
                  >
                    {t('common.cancel', 'Batal')}
                  </button>
                  <button
                    type="submit"
                    disabled={isCorrecting}
                    className="px-6 py-2.5 rounded-xl font-bold text-white bg-blue-600 hover:bg-blue-700 active:scale-95 transition-all text-xs uppercase tracking-wider disabled:opacity-50 flex items-center gap-2"
                  >
                    {isCorrecting ? (
                      <><Loader2 className="w-4 h-4 animate-spin" /> {t('common.saving', 'Menyimpan...')}</>
                    ) : (
                      <><CheckCircle2 className="w-4 h-4" /> {t('attendanceModals.correction.saveBtn', 'Simpan Koreksi')}</>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* 5. Cetak Laporan Absen (Individu) Modal */}
      {isReportOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 print:hidden animate-in fade-in duration-200">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => setReportOpen(false)} />
          <div className="bg-card w-full max-w-4xl relative z-10 overflow-hidden shadow-2xl rounded-3xl flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-border flex justify-between items-center bg-secondary">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-emerald-50 rounded-xl flex items-center justify-center border border-emerald-100 shadow-sm">
                  <Printer className="w-6 h-6 text-emerald-600" />
                </div>
                <div>
                  <h3 className="font-bold text-foreground text-lg tracking-tight">{t('attendanceModals.report.title', 'Cetak Laporan Absensi')}</h3>
                  <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-wider mt-0.5">{t('attendanceModals.report.subtitle', 'Laporan Rekapitulasi per Individu')}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={handlePrintAllReports} className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-[10px] font-bold uppercase tracking-wider flex items-center gap-2 transition-all shadow-sm active:scale-95">
                  <Printer className="w-3.5 h-3.5" /> {t('attendanceModals.report.printAll', 'Cetak Semua')}
                </button>
                <button type="button" onClick={() => setReportOpen(false)} className="w-10 h-10 flex items-center justify-center hover:bg-border rounded-xl transition-all">
                  <X className="w-5 h-5 text-foreground/70" />
                </button>
              </div>
            </div>
            
            <div className="p-6 border-b border-border flex flex-col gap-4 bg-card shrink-0">
              <div className="flex flex-col md:flex-row items-center gap-4">
                <div className="w-full md:w-1/3">
                  <label className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider mb-2 block">{t('attendanceModals.report.selectMonth', 'Pilih Periode Bulan')}</label>
                  <input 
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-sm font-semibold text-foreground focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 uppercase"
                  />
                </div>
                <div className="w-full md:w-2/3 bg-blue-50 border border-blue-100 p-3 rounded-xl flex items-start gap-3 mt-4 md:mt-0">
                  <AlertCircle className="w-5 h-5 text-blue-600 shrink-0" />
                  <p className="text-xs text-blue-800 font-medium leading-relaxed">
                    {t('attendanceModals.report.realtimeInfo', 'Laporan akan ditarik secara Real-Time dari riwayat absensi pada bulan terpilih, lengkap dengan format A4 dan detail keterlambatan.')}
                  </p>
                </div>
              </div>

              <div className="flex flex-col md:flex-row gap-3">
                <div className="w-full md:w-1/2 relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-foreground/50" />
                  <input 
                    type="text"
                    placeholder={t('employees.filters.placeholder', 'Cari Nama / NIK Karyawan...')}
                    value={reportSearch}
                    onChange={(e) => setReportSearch(e.target.value)}
                    className="w-full bg-card border border-border rounded-xl pl-9 pr-4 py-2 text-[11px] font-bold text-foreground focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 placeholder:text-foreground/50"
                  />
                </div>
                <div className="w-full md:w-1/2 relative">
                  <select 
                    value={reportDept}
                    onChange={(e) => setReportDept(e.target.value)}
                    className="w-full bg-card border border-border rounded-xl pl-4 pr-10 py-2 text-[11px] font-bold text-foreground focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 appearance-none uppercase"
                  >
                    <option value="">{t('employees.filters.allDepts', 'SEMUA DEPARTEMEN')}</option>
                    {reportEmployees && Array.from(new Set(reportEmployees.map(e => e.dept || 'UMUM'))).sort().map(dept => (
                      <option key={dept} value={dept}>{dept}</option>
                    ))}
                  </select>
                  <Filter className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-foreground/50 pointer-events-none" />
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-secondary/50 p-6">
              {reportEmployees ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {reportEmployees.filter(emp => {
                    const searchLower = reportSearch.toLowerCase();
                    const matchSearch = emp.name.toLowerCase().includes(searchLower) || 
                                        (emp.id || '').toLowerCase().includes(searchLower);
                    const matchDept = reportDept ? (emp.dept || 'UMUM') === reportDept : true;
                    return matchSearch && matchDept;
                  }).map(emp => (
                    <div key={emp.id} className="bg-card border border-border rounded-2xl p-4 hover:border-emerald-300 transition-all shadow-sm flex flex-col gap-4">
                      <div>
                        <h4 className="font-bold text-foreground text-sm truncate" title={emp.name}>{emp.name}</h4>
                        <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-wider mt-1">{emp.id} | {emp.dept || 'UMUM'}</p>
                      </div>
                      
                      <div className="flex justify-between items-end mt-auto">
                        <div>
                          <p className="text-[9px] font-bold text-foreground/50 inline-block uppercase tracking-wider">
                            {selectedMonth}
                          </p>
                        </div>
                        <button 
                          type="button"
                          onClick={() => handlePrintReport(emp)}
                          className="flex items-center gap-2 bg-slate-800 hover:bg-slate-900 text-white px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all active:scale-95 shadow-sm"
                        >
                          <Printer className="w-3 h-3" /> {t('common.print', 'Cetak')}
                        </button>
                      </div>
                    </div>
                  ))}
                  {reportEmployees.filter(emp => {
                    const searchLower = reportSearch.toLowerCase();
                    const matchSearch = emp.name.toLowerCase().includes(searchLower) || 
                                        (emp.id || '').toLowerCase().includes(searchLower);
                    const matchDept = reportDept ? (emp.dept || 'UMUM') === reportDept : true;
                    return matchSearch && matchDept;
                  }).length === 0 && (
                    <div className="col-span-full py-12 text-center text-foreground/70 font-medium text-sm">{t('attendanceModals.report.noMatch', 'Tidak ada karyawan yang sesuai filter.')}</div>
                  )}
                </div>
              ) : (
                <div className="py-24 text-center">
                  <Loader2 className="w-8 h-8 animate-spin text-foreground/40 mx-auto" />
                  <p className="text-xs text-foreground/50 font-bold uppercase tracking-widest mt-4 animate-pulse">{t('employees.table.loadingData', 'Memuat Data Karyawan...')}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 6. CCTV Photo Modal */}
      {photoModal.isOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 print:hidden animate-in fade-in duration-200">
          <div 
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-md" 
            onClick={() => setPhotoModal(prev => ({ ...prev, isOpen: false }))} 
          />
          
          <div className="bg-card w-full max-w-lg relative z-10 overflow-hidden shadow-2xl rounded-3xl border border-border animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="px-6 py-4 bg-secondary border-b border-border flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-indigo-50 rounded-xl flex items-center justify-center border border-indigo-100 shadow-sm">
                  <Camera className="w-5 h-5 text-indigo-600" />
                </div>
                <div>
                  <h3 className="font-bold text-foreground text-sm tracking-tight">
                    {photoModal.source === 'face_web' ? t('attendanceModals.photo.faceWebTitle', 'Foto Absen Wajah & GPS') : t('attendanceModals.photo.cctvTitle', 'Foto Capture CCTV')}
                  </h3>
                  <p className="text-[10px] text-foreground/70 font-bold uppercase tracking-wider mt-0.5">{photoModal.employeeName}</p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setPhotoModal(prev => ({ ...prev, isOpen: false }))} 
                className="w-8 h-8 flex items-center justify-center hover:bg-border rounded-lg transition-all"
              >
                <X className="w-4 h-4 text-foreground/70" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4">
              <div className="relative aspect-video w-full bg-slate-950 rounded-2xl overflow-hidden border border-border flex items-center justify-center shadow-inner">
                {photoModal.photoUrl ? (
                  <img 
                    src={getFileUrl(photoModal.photoUrl)} 
                    alt="CCTV Snap" 
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <p className="text-foreground/70 text-xs uppercase font-bold tracking-widest">{t('attendanceModals.photo.notFound', 'Foto tidak ditemukan')}</p>
                )}
                {photoModal.similarity != null && (() => {
                  const tier = getMatchTier(photoModal.similarity);
                  return (
                    <div className="absolute bottom-4 right-4 bg-slate-900/80 backdrop-blur text-white px-3 py-1.5 rounded-xl text-[10px] font-black border border-slate-700 shadow flex items-center gap-1.5">
                      <ShieldCheck className={`w-3.5 h-3.5 ${tier.badgeIcon}`} />
                      <span>AI MATCH: {tier.pct}%</span>
                    </div>
                  );
                })()}
              </div>

              {/* Metadata Info */}
              <div className="grid grid-cols-2 gap-4 bg-secondary p-4 rounded-2xl border border-border text-xs font-bold text-foreground">
                <div className="space-y-1">
                  <span className="block text-[9px] text-foreground/50 uppercase tracking-wider">{t('attendanceModals.photo.detectionType', 'Tipe Deteksi')}</span>
                  <span className="text-foreground uppercase">{photoModal.type}</span>
                </div>
                <div className="space-y-1">
                  <span className="block text-[9px] text-foreground/50 uppercase tracking-wider">{t('attendanceModals.photo.cameraSource', 'Kamera / Sumber')}</span>
                  <span className="text-foreground uppercase">
                    {photoModal.cameraId || (photoModal.source === 'face_web' ? 'HP / Web Face ID' : 'CAMERA_01')}
                  </span>
                </div>
              </div>

              {/* GPS Audit Info (if available) */}
              {photoModal.lat != null && photoModal.lng != null && (
                <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-4 flex items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-blue-700">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('exportDialog.columns.location', 'Lokasi GPS')}</span>
                      {photoModal.accuracy != null && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 text-[9px]">
                          ±{Math.round(photoModal.accuracy)}m
                        </span>
                      )}
                      {photoModal.gpsFlag && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px]">
                          {photoModal.gpsFlag}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-foreground/80 truncate">
                      {Number(photoModal.lat).toFixed(6)}, {Number(photoModal.lng).toFixed(6)}
                    </p>
                  </div>
                  <a
                    href={`https://www.google.com/maps?q=${photoModal.lat},${photoModal.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all"
                  >
                    <span>Maps</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

              {/* Quality Indicator Panel */}
              {photoModal.similarity != null && (() => {
                const tier = getMatchTier(photoModal.similarity);
                return (
                  <div className={`rounded-2xl border p-4 space-y-2 ${tier.panel}`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {tier.key === 'LOW'
                          ? <AlertCircle className="w-4 h-4" />
                          : <ShieldCheck className="w-4 h-4" />}
                        <span className="text-xs font-bold uppercase tracking-wider">{tier.label}</span>
                      </div>
                      <span className="text-sm font-black tabular-nums">{tier.pct}%</span>
                    </div>
                    <p className="text-[11px] leading-relaxed font-medium opacity-90">{tier.advice}</p>
                  </div>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 bg-secondary border-t border-border flex justify-end">
              <button 
                type="button"
                onClick={() => setPhotoModal(prev => ({ ...prev, isOpen: false }))}
                className="px-6 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all active:scale-95 shadow-sm"
              >
                {t('common.closePreview', 'Tutup Preview')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default AttendanceModals;
