import React, { useState, useRef, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, AlertCircle, Upload, Loader2, CheckCircle, XCircle, ScanFace, RotateCcw } from 'lucide-react';
import api from '../../services/api';

const CCTVEnrollmentTab = ({ employee }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [capturedImages, setCapturedImages] = useState([]);
  const [embeddings, setEmbeddings] = useState([]);
  const [enrollmentStatus, setEnrollmentStatus] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [phaseIndex, setPhaseIndex] = useState(-1);
  const [phaseState, setPhaseState] = useState('idle'); // idle | countdown | verifying | success | failed
  const [countdown, setCountdown] = useState(3);
  const streamRef = useRef(null);
  const countdownRef = useRef(null);

  const phases = [
    { key: "front", title: t("cctvEnroll.phases.frontTitle", "Tatap Depan"), short: t("cctvEnroll.phases.frontShort", "Depan"), desc: t("cctvEnroll.phases.frontDesc", "Tatap lurus ke arah kamera"), icon: "⬆️" },
    { key: "left", title: t("cctvEnroll.phases.leftTitle", "Tengok Kiri"), short: t("cctvEnroll.phases.leftShort", "Kiri"), desc: t("cctvEnroll.phases.leftDesc", "Tengokkan wajah sedikit ke kiri (jangan berlebihan)"), icon: "⬅️" },
    { key: "right", title: t("cctvEnroll.phases.rightTitle", "Tengok Kanan"), short: t("cctvEnroll.phases.rightShort", "Kanan"), desc: t("cctvEnroll.phases.rightDesc", "Tengokkan wajah sedikit ke kanan (jangan berlebihan)"), icon: "➡️" },
    { key: "top", title: t("cctvEnroll.phases.topTitle", "Tengok Atas"), short: t("cctvEnroll.phases.topShort", "Atas"), desc: t("cctvEnroll.phases.topDesc", "Angkat dagu sedikit ke atas"), icon: "🔼" },
    { key: "bottom", title: t("cctvEnroll.phases.bottomTitle", "Tengok Bawah"), short: t("cctvEnroll.phases.bottomShort", "Bawah"), desc: t("cctvEnroll.phases.bottomDesc", "Tundukkan wajah sedikit ke bawah"), icon: "🔽" },
  ];

  const envUrl = import.meta.env.VITE_AI_ENGINE_URL;
  const aiUrl = (envUrl && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1'))
    ? envUrl
    : `${window.location.protocol}//${window.location.hostname}:8002`;

  const startCamera = async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Akses webcam diblokir oleh browser karena koneksi belum HTTPS (IP LAN). Silakan gunakan tombol "Upload Foto Wajah" di samping, atau buka melalui localhost.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: 'user' }
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setCameraActive(true);
      setEnrollmentStatus(null);
      setErrorMsg('');
      setPhaseIndex(-1);
      setPhaseState('idle');
      setCapturedImages([]);
      setEmbeddings([]);
    } catch (err) {
      setErrorMsg('Gagal mengakses kamera: ' + err.message);
    }
  };

  const stopCamera = () => {
    if (countdownRef.current) clearTimeout(countdownRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setPhaseIndex(-1);
    setPhaseState('idle');
  };

  useEffect(() => () => stopCamera(), []);

  const captureFrame = useCallback(() => {
    if (!videoRef.current || !canvasRef.current) return null;
    const canvas = canvasRef.current;
    const video = videoRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.9);
  }, []);

  // Send to AI engine and verify
  const sendToAI = async (imgData) => {
    const fetchRes = await fetch(imgData);
    const blob = await fetchRes.blob();
    const formData = new FormData();
    formData.append('file', blob, 'face.jpg');

    // employee.dbId is integer — AI Engine expects int
    const empId = employee.dbId || employee.id;
    const response = await fetch(`${aiUrl}/enroll?employee_id=${empId}`, {
      method: 'POST',
      body: formData
    });

    if (!response.ok) {
      let detail = '';
      try {
        const errJson = await response.json();
        detail = errJson.detail || '';
      } catch (e) {
        detail = await response.text();
      }
      if (response.status === 403 && detail.toLowerCase().includes('liveness')) {
         throw new Error("Liveness gagal: Jangan gunakan foto! Tampilkan wajah asli Anda.");
      }
      throw new Error(detail || `AI Engine Error ${response.status}`);
    }

    const result = await response.json();
    if (result.success && result.embedding) {
      return result.embedding;
    }
    throw new Error(result.detail || 'Wajah tidak terdeteksi dalam gambar');
  };

  // Start the guided sequence from phase 0
  const startSequence = () => {
    if (!employee?.dbId || !cameraActive) return;
    setCapturedImages([]);
    setEmbeddings([]);
    setErrorMsg('');
    setEnrollmentStatus('capturing');
    beginPhase(0, [], []);
  };

  // Begin a specific phase with countdown
  const beginPhase = (index, currentImages, currentEmbs) => {
    setPhaseIndex(index);
    setPhaseState('countdown');
    setErrorMsg('');
    let count = 3;
    setCountdown(count);

    const tick = () => {
      count--;
      if (count > 0) {
        setCountdown(count);
        countdownRef.current = setTimeout(tick, 1000);
      } else {
        setCountdown(0);
        // Capture and verify
        captureAndVerify(index, currentImages, currentEmbs);
      }
    };
    countdownRef.current = setTimeout(tick, 1000);
  };

  // Capture frame and send to AI for verification
  const captureAndVerify = async (index, currentImages, currentEmbs) => {
    setPhaseState('verifying');
    const img = captureFrame();
    if (!img) {
      setPhaseState('failed');
      setErrorMsg('Kamera gagal menangkap gambar.');
      return;
    }

    try {
      const emb = await sendToAI(img);
      // SUCCESS
      const newImages = [...currentImages, img];
      const newEmbs = [...currentEmbs, emb];
      setCapturedImages(newImages);
      setEmbeddings(newEmbs);
      setPhaseState('success');

      // Auto-advance after short delay
      setTimeout(() => {
        if (index + 1 < phases.length) {
          beginPhase(index + 1, newImages, newEmbs);
        } else {
          // All phases done — finalize
          finalizeEnrollment(newEmbs);
        }
      }, 1000);
    } catch (err) {
      setPhaseState('failed');
      setErrorMsg(`Fase "${phases[index].title}" gagal: ${err.message}`);
    }
  };

  // Retry current phase (user clicks button, no auto-loop)
  const retryPhase = () => {
    if (phaseIndex >= 0 && phaseIndex < phases.length) {
      beginPhase(phaseIndex, capturedImages, embeddings);
    }
  };

  // Fallback: Upload 1-5 face photos from disk/mobile when accessing via HTTP LAN IP without webcam
  const handleUploadPhotos = async (e) => {
    const files = Array.from(e.target.files || []).slice(0, 5);
    e.target.value = '';
    if (files.length === 0) return;

    setErrorMsg('');
    setEnrollmentStatus('processing');
    const uploadedImgs = [];
    const extractedEmbs = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Gagal membaca file foto'));
          reader.readAsDataURL(files[i]);
        });
        const emb = await sendToAI(dataUrl);
        uploadedImgs.push(dataUrl);
        extractedEmbs.push(emb);
      }
      setCapturedImages(uploadedImgs);
      setEmbeddings(extractedEmbs);
      await finalizeEnrollment(extractedEmbs);
    } catch (err) {
      setEnrollmentStatus('error');
      setErrorMsg(`Gagal memproses foto unggahan: ${err.message}`);
    }
  };

  // Save averaged embedding to database
  const finalizeEnrollment = async (allEmbeddings) => {
    setPhaseState('idle');
    setPhaseIndex(-1);
    setEnrollmentStatus('processing');

    try {
      const dbIdVal = employee.dbId || employee.id;

      // Proteksi duplikasi wajah: cek apakah wajah ini sangat mirip karyawan lain.
      try {
        const dupRes = await fetch(`${aiUrl}/enroll/check-duplicate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ employee_id: dbIdVal, embeddings: allEmbeddings })
        });
        if (dupRes.ok) {
          const dup = await dupRes.json();
          if (dup.is_duplicate) {
            const pct = Math.round((dup.similarity || 0) * 100);
            const lanjut = window.confirm(
              `PERINGATAN: Wajah ini sangat mirip (${pct}%) dengan karyawan "${dup.matched_name}".\n\n` +
              `Ini bisa berarti orang yang sama didaftarkan dua kali, atau dua orang berwajah sangat mirip (mis. kembar). ` +
              `Absensi CCTV berisiko tertukar.\n\nTetap simpan pendaftaran ini?`
            );
            if (!lanjut) {
              setEnrollmentStatus(null);
              setErrorMsg(`Pendaftaran dibatalkan: wajah mirip dengan ${dup.matched_name} (${pct}%).`);
              return;
            }
          }
        }
      } catch (e) {
        // Cek duplikat gagal (mis. AI Engine sibuk) — jangan blok penyimpanan.
        console.warn('Lewati cek duplikat wajah:', e.message);
      }

      await api.put(`/employees/${dbIdVal}`, {
        faceEmbeddingV2: allEmbeddings,
        faceSamples: allEmbeddings.length,
        faceStatus: 'ENROLLED',
      });
      fetch(`${aiUrl}/cache/reload`, { method: 'POST' }).catch(() => {});

      setEnrollmentStatus('success');
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['employee', dbIdVal] });
    } catch (err) {
      setEnrollmentStatus('error');
      setErrorMsg('Gagal menyimpan ke server: ' + (err.response?.data?.message || err.message));
    }
  };

  if (!employee?.dbId) {
    return (
      <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
        <AlertCircle className="w-12 h-12 text-amber-500 mb-4" />
        <h4 className="text-lg font-bold text-foreground">{t('cctvEnroll.saveEmployeeFirst', 'Simpan Karyawan Dahulu')}</h4>
        <p className="text-sm text-foreground/70 mt-2">
          {t('cctvEnroll.saveEmployeeFirstDesc', 'Simpan data karyawan ini terlebih dahulu sebelum melakukan pendaftaran wajah CCTV.')}
        </p>
      </div>
    );
  }

  return (
    <div className="flex justify-center pb-8">
      <div className="w-full max-w-lg space-y-5">
        <h4 className="text-sm font-bold text-blue-600 uppercase tracking-wider flex items-center gap-2">
          <ScanFace className="w-5 h-5" /> {t('cctvEnroll.heading', 'Registrasi CCTV Face (InsightFace)')}
        </h4>

        <div className="bg-secondary border border-border rounded-2xl p-4 text-xs text-foreground/80">
          <strong className="text-foreground">{t('cctvEnroll.howItWorks', 'Cara Kerja:')}</strong> {t('cctvEnroll.howItWorksDesc', 'Sistem akan memandu Anda mengambil foto wajah dari 5 sisi. Setiap foto langsung diverifikasi oleh AI Engine. Jika gagal, Anda bisa klik "Ulangi" tanpa perlu mulai dari awal.')}
        </div>

        {/* Camera Preview */}
        <div className="relative bg-slate-900 rounded-2xl overflow-hidden aspect-video border border-border shadow-sm">
          <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
          
          {!cameraActive && (
            <div className="absolute inset-0 bg-slate-900 flex flex-col items-center justify-center text-foreground/50 space-y-3 z-20">
              <Camera className="w-12 h-12 opacity-50" />
              <p className="text-sm font-medium">{t('cctvEnroll.cameraOff', 'Kamera belum aktif')}</p>
            </div>
          )}

          {/* HUD Overlay */}
          {phaseIndex >= 0 && phaseIndex < phases.length && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-between p-5">
              {/* Phase title */}
              <div className="bg-blue-600/90 backdrop-blur text-white px-6 py-2 rounded-full shadow-xl">
                <p className="font-bold text-base uppercase tracking-wider">
                  {phases[phaseIndex].icon} {phases[phaseIndex].title} ({phaseIndex + 1}/{phases.length})
                </p>
              </div>

              {/* Center indicator */}
              <div className="flex items-center justify-center">
                {phaseState === 'countdown' && (
                  <span className="text-8xl font-black text-white drop-shadow-[0_4px_8px_rgba(0,0,0,0.7)]">
                    {countdown}
                  </span>
                )}
                {phaseState === 'verifying' && (
                  <div className="bg-card/90 rounded-2xl px-8 py-5 text-center backdrop-blur shadow-2xl">
                    <Loader2 className="w-10 h-10 animate-spin text-blue-600 mx-auto mb-2" />
                    <p className="text-sm font-bold text-foreground">{t('cctvEnroll.verifying', 'Memverifikasi wajah...')}</p>
                  </div>
                )}
                {phaseState === 'success' && (
                  <div className="bg-emerald-500/90 rounded-2xl px-8 py-5 text-center backdrop-blur shadow-2xl">
                    <CheckCircle className="w-10 h-10 text-white mx-auto mb-2" />
                    <p className="text-sm font-bold text-white">{t('common.success', 'Berhasil!')}</p>
                  </div>
                )}
                {phaseState === 'failed' && (
                  <div className="bg-rose-500/90 rounded-2xl px-8 py-5 text-center backdrop-blur shadow-2xl">
                    <XCircle className="w-10 h-10 text-white mx-auto mb-2" />
                    <p className="text-sm font-bold text-white">{t('cctvEnroll.readFailed', 'Gagal Terbaca')}</p>
                  </div>
                )}
              </div>

              {/* Instruction */}
              <div className="bg-black/50 backdrop-blur text-white px-6 py-3 rounded-2xl shadow-lg border border-white/20 text-center">
                <p className="text-sm font-medium">{phases[phaseIndex].desc}</p>
              </div>
            </div>
          )}
          
          <canvas ref={canvasRef} className="hidden" />
        </div>

        {/* Progress bar */}
        <div className="flex gap-2 justify-center">
          {phases.map((p, idx) => (
            <div key={p.title} className="flex flex-col items-center gap-1">
              <div className={`w-14 h-2 rounded-full transition-all duration-300 ${
                idx < capturedImages.length ? 'bg-emerald-500' : 
                idx === phaseIndex ? 'bg-blue-500 animate-pulse' : 'bg-border'
              }`} />
              <span className="text-[9px] text-foreground/50 font-medium">{p.short}</span>
            </div>
          ))}
        </div>

        {/* Controls */}
        <div className="flex gap-3 justify-center flex-wrap">
          {!cameraActive ? (
            <>
              <button type="button" onClick={startCamera}
                className="px-6 py-3 bg-blue-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider hover:bg-blue-700 transition-all flex items-center gap-2 shadow-sm">
                <Camera className="w-4 h-4" /> {t('cctvEnroll.enableCamera', 'Aktifkan Kamera')}
              </button>
              <label className="px-6 py-3 bg-emerald-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider hover:bg-emerald-700 transition-all flex items-center gap-2 shadow-sm cursor-pointer">
                <Upload className="w-4 h-4" /> {t('cctvEnroll.uploadPhotos', 'Upload Foto Wajah (1–5 Foto)')}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleUploadPhotos}
                  disabled={enrollmentStatus === 'processing'}
                  className="hidden"
                />
              </label>
            </>
          ) : (
            <>
              {phaseState === 'idle' && enrollmentStatus !== 'processing' && enrollmentStatus !== 'success' && (
                <button type="button" onClick={startSequence}
                  className="px-6 py-3 bg-emerald-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider hover:bg-emerald-700 transition-all flex items-center gap-2 shadow-sm">
                  <Upload className="w-4 h-4" /> {t('cctvEnroll.startGuide', 'Mulai Panduan (5 Sisi)')}
                </button>
              )}
              {phaseState === 'failed' && (
                <button type="button" onClick={retryPhase}
                  className="px-6 py-3 bg-amber-500 text-white rounded-xl text-xs font-bold uppercase tracking-wider hover:bg-amber-600 transition-all flex items-center gap-2 shadow-sm animate-bounce">
                  <RotateCcw className="w-4 h-4" /> {t('cctvEnroll.retryPhase', 'Ulangi Fase Ini')}
                </button>
              )}
              <button type="button" onClick={stopCamera}
                className="px-6 py-3 bg-secondary text-foreground/80 rounded-xl text-xs font-bold uppercase tracking-wider hover:bg-border transition-all">
                {t('cctvEnroll.turnOff', 'Matikan')}
              </button>
            </>
          )}
        </div>

        {/* Status Messages */}
        {enrollmentStatus === 'processing' && (
          <div className="flex items-center gap-3 bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm font-medium text-blue-800">
            <Loader2 className="w-5 h-5 animate-spin shrink-0" /> {t('cctvEnroll.savingEmbeddings', 'Menyimpan rata-rata 5 embedding ke database...')}
          </div>
        )}
        {enrollmentStatus === 'success' && (
          <div className="flex items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm font-bold text-emerald-800">
            <CheckCircle className="w-5 h-5 shrink-0" /> {t('cctvEnroll.savedSuccess', 'Registrasi Wajah 5-Sisi Berhasil Tersimpan!')}
          </div>
        )}
        {errorMsg && (
          <div className="flex items-center gap-3 bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm font-medium text-rose-800">
            <XCircle className="w-5 h-5 shrink-0" /> {errorMsg}
          </div>
        )}

        {/* Thumbnails */}
        {capturedImages.length > 0 && (
          <div>
            <p className="text-xs text-foreground/70 mb-2 font-medium">{t('cctvEnroll.verifiedPhotos', { count: capturedImages.length, total: phases.length, defaultValue: `Foto terverifikasi (${capturedImages.length}/${phases.length})` })}</p>
            <div className="flex gap-2 flex-wrap">
              {capturedImages.map((img, i) => (
                <div key={i} className="relative">
                  <img src={img} alt={phases[i]?.title} className="w-16 h-16 rounded-lg object-cover border-2 border-emerald-400 shadow-sm" />
                  <div className="absolute -top-1 -right-1 bg-emerald-500 rounded-full w-4 h-4 flex items-center justify-center">
                    <CheckCircle className="w-3 h-3 text-white" />
                  </div>
                  <div className="absolute bottom-0 inset-x-0 bg-black/60 text-[8px] text-white text-center py-0.5 rounded-b-lg">
                    {phases[i]?.title}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

      </div>
    </div>
  );
};

export default CCTVEnrollmentTab;
