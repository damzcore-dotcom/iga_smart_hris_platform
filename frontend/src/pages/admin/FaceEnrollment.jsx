import { useState, useRef, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, UserCheck, AlertCircle, Upload, Loader2, CheckCircle, XCircle, ScanFace, Search, RotateCcw } from 'lucide-react';
import api, { employeeAPI, getAiEngineUrl } from '../../services/api';

const FaceEnrollment = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const countdownRef = useRef(null);
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [positionFilter, setPositionFilter] = useState('');
  const [capturedImages, setCapturedImages] = useState([]);
  const [collectedEmbeddings, setCollectedEmbeddings] = useState([]);
  const [enrollmentStatus, setEnrollmentStatus] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const streamRef = useRef(null);
  const [phaseIndex, setPhaseIndex] = useState(-1);
  const [phaseState, setPhaseState] = useState('idle'); // idle | countdown | verifying | success | failed
  const [countdown, setCountdown] = useState(3);

  const phases = [
    { key: "front", icon: "⬆️", titleFallback: "Tatap Depan", descFallback: "Tatap lurus ke arah kamera", shortFallback: "Depan" },
    { key: "left", icon: "⬅️", titleFallback: "Tengok Kiri", descFallback: "Tengokkan wajah sedikit ke kiri (jangan berlebihan)", shortFallback: "Kiri" },
    { key: "right", icon: "➡️", titleFallback: "Tengok Kanan", descFallback: "Tengokkan wajah sedikit ke kanan (jangan berlebihan)", shortFallback: "Kanan" },
    { key: "top", icon: "🔼", titleFallback: "Tengok Atas", descFallback: "Angkat dagu sedikit ke atas", shortFallback: "Atas" },
    { key: "bottom", icon: "🔽", titleFallback: "Tengok Bawah", descFallback: "Tundukkan wajah sedikit ke bawah", shortFallback: "Bawah" },
  ];

  const aiUrl = getAiEngineUrl();

  // Data Options
  const { data: optionsData } = useQuery({
    queryKey: ['master-options'],
    queryFn: () => employeeAPI.getMasterOptions({}),
  });
  const masterOptions = optionsData?.data || { departments: [], positions: [], sections: [] };

  // Fetch employees
  const { data: employeesData, isLoading: loadingEmployees } = useQuery({
    queryKey: ['employees-enrollment', { search: searchQuery, dept: deptFilter, position: positionFilter, excludeBhl: true }],
    queryFn: () => employeeAPI.getAll({ search: searchQuery, dept: deptFilter, position: positionFilter, limit: 100, excludeBhl: true }),
    keepPreviousData: true,
  });
  const filteredEmployees = employeesData?.data || [];

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: 'user' }
      });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCameraActive(true);
      setEnrollmentStatus(null);
      setErrorMsg('');
      setPhaseIndex(-1);
      setPhaseState('idle');
      setCapturedImages([]);
      setCollectedEmbeddings([]);
    } catch (err) {
      setErrorMsg(t('faceEnrollment.errorCameraAccess', { message: err.message }));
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

  // Send single image to AI Engine — uses integer ID
  const sendToAI = async (imgData) => {
    const fetchRes = await fetch(imgData);
    const blob = await fetchRes.blob();
    const formData = new FormData();
    formData.append('file', blob, 'face.jpg');

    const empId = selectedEmployee.id; // integer from DB
    const response = await fetch(`${aiUrl}/enroll?employee_id=${empId}`, {
      method: 'POST',
      body: formData
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(t('faceEnrollment.errorAIEngine', { status: response.status, text: errText }));
    }

    const result = await response.json();
    if (result.success && result.embedding) {
      return result.embedding;
    }
    throw new Error(result.detail || t('faceEnrollment.errorFaceNotDetected'));
  };

  const startSequence = () => {
    if (!selectedEmployee || !cameraActive) return;
    setCapturedImages([]);
    setCollectedEmbeddings([]);
    setErrorMsg('');
    setEnrollmentStatus('capturing');
    beginPhase(0, [], []);
  };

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
        captureAndVerify(index, currentImages, currentEmbs);
      }
    };
    countdownRef.current = setTimeout(tick, 1000);
  };

  const captureAndVerify = async (index, currentImages, currentEmbs) => {
    setPhaseState('verifying');
    const img = captureFrame();
    if (!img) {
      setPhaseState('failed');
      setErrorMsg(t('faceEnrollment.errorFrameCapture'));
      return;
    }

      try {
        const emb = await sendToAI(img);
        // SUCCESS
        const newImages = [...currentImages, img];
        const newEmbs = [...currentEmbs, emb];
        setCapturedImages(newImages);
        setCollectedEmbeddings(newEmbs);
        setPhaseState('success');
  
        setTimeout(() => {
          if (index + 1 < phases.length) {
            beginPhase(index + 1, newImages, newEmbs);
          } else {
            finalizeEnrollment(newEmbs);
          }
        }, 1000);
      } catch (err) {
        setPhaseState('failed');
        setErrorMsg(t('faceEnrollment.errorSave', { message: err.message }));
      }
    };
  
    const retryPhase = () => {
      if (phaseIndex >= 0 && phaseIndex < phases.length) {
        beginPhase(phaseIndex, capturedImages, collectedEmbeddings);
      }
    };

  const finalizeEnrollment = async (allEmbeddings) => {
    setPhaseState('idle');
    setPhaseIndex(-1);
    setEnrollmentStatus('processing');

    try {
      const dbIdVal = selectedEmployee.dbId || selectedEmployee.id;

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
        console.warn('Lewati cek duplikat wajah:', e.message);
      }

      await api.put(`/employees/${dbIdVal}`, {
        faceEmbeddingV2: allEmbeddings,
        faceSamples: allEmbeddings.length,
        faceStatus: 'ENROLLED',
      });

      setEnrollmentStatus('success');
      setSelectedEmployee(prev => ({ ...prev, faceEmbeddingV2: allEmbeddings, faceStatus: 'ENROLLED' }));
      queryClient.invalidateQueries({ queryKey: ['employees-enrollment'] });
      queryClient.invalidateQueries({ queryKey: ['employees'] });
    } catch (err) {
      setEnrollmentStatus('error');
      setErrorMsg(t('faceEnrollment.errorSave', { message: err.response?.data?.message || err.message }));
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-3">
          <ScanFace className="w-7 h-7 text-blue-600" />
          {t('faceEnrollment.title')}
        </h1>
        <p className="text-sm text-foreground/70 mt-1">{t('faceEnrollment.subtitle')}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Employee Selection */}
        <div className="bg-card rounded-xl border border-border shadow-sm p-5 space-y-4">
          <h3 className="font-semibold text-foreground flex items-center gap-2 text-sm">
            <UserCheck className="w-4 h-4" /> {t('faceEnrollment.selectEmployee')}
          </h3>

          <div className="space-y-3 pb-2 border-b border-border">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-foreground/50" />
              <input
                type="text" placeholder={t('faceEnrollment.searchPlaceholder')}
                className="w-full pl-9 pr-3 py-2 border border-border rounded-lg text-xs focus:ring-1 focus:ring-blue-500 outline-none"
                value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={deptFilter} onChange={e => setDeptFilter(e.target.value)}
                className="w-full bg-secondary border border-border rounded-lg px-2 py-2 text-xs font-medium text-foreground outline-none">
                <option value="">{t('faceEnrollment.allDept')}</option>
                {masterOptions.departments.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
              </select>
              <select value={positionFilter} onChange={e => setPositionFilter(e.target.value)}
                className="w-full bg-secondary border border-border rounded-lg px-2 py-2 text-xs font-medium text-foreground outline-none">
                <option value="">{t('faceEnrollment.allRank')}</option>
                {masterOptions.positions.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto space-y-1 pr-1">
            {loadingEmployees ? (
              <div className="flex items-center justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-blue-500" /></div>
            ) : filteredEmployees.length === 0 ? (
              <p className="text-xs text-foreground/50 text-center py-6">{t('faceEnrollment.noEmployees')}</p>
            ) : (
              filteredEmployees.map(emp => (
                <button key={emp.id}
                  onClick={() => { setSelectedEmployee(emp); setEnrollmentStatus(null); setCapturedImages([]); setCollectedEmbeddings([]); setPhaseIndex(-1); setPhaseState('idle'); }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-sm transition-all flex items-center justify-between group ${
                    selectedEmployee?.id === emp.id ? 'bg-blue-50 border border-blue-200 text-blue-800 font-semibold' : 'hover:bg-secondary text-foreground'
                  }`}>
                  <div>
                    <div className="font-medium">{emp.name}</div>
                    <div className="text-xs text-foreground/50">{emp.employeeCode} • {emp.department?.name}</div>
                  </div>
                  {(emp.faceEmbeddingV2 || emp.faceStatus === 'ENROLLED') ? (
                    <span className="text-[10px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-semibold">ENROLLED</span>
                  ) : (
                    <span className="text-[10px] bg-orange-100 text-orange-600 px-2 py-0.5 rounded-full font-semibold">PENDING</span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>

        {/* Camera + Capture */}
        <div className="lg:col-span-2 bg-card rounded-xl border border-border shadow-sm p-5 space-y-4">
          <h3 className="font-semibold text-foreground flex items-center gap-2 text-sm">
            <Camera className="w-4 h-4" /> {t('faceEnrollment.liveCameraPreview')}
          </h3>

          <div className="bg-secondary border border-border rounded-xl p-3 text-xs text-foreground/80" dangerouslySetInnerHTML={{ __html: t('faceEnrollment.howItWorks') }} />

          {/* Camera feed */}
          <div className="relative bg-slate-900 rounded-xl overflow-hidden aspect-video border border-border shadow-sm">
            <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
            
            {!cameraActive && (
              <div className="absolute inset-0 bg-slate-900 flex flex-col items-center justify-center text-foreground/50 space-y-3 z-20">
                <Camera className="w-12 h-12" />
                <p className="text-sm">{t('faceEnrollment.cameraInactive')}</p>
              </div>
            )}

            {/* Employee overlay */}
            {selectedEmployee && cameraActive && (
              <div className="absolute top-3 left-3 bg-black/60 text-white text-xs px-3 py-1.5 rounded-lg backdrop-blur-sm z-30">
                {selectedEmployee.name} ({selectedEmployee.employeeCode})
              </div>
            )}

            {/* HUD Overlay */}
            {phaseIndex >= 0 && phaseIndex < phases.length && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-between p-5">
                <div className="bg-blue-600/90 backdrop-blur text-white px-6 py-2 rounded-full shadow-xl">
                  <p className="font-bold text-base uppercase tracking-wider">
                    {phases[phaseIndex].icon} {t(`faceEnrollment.phases.${phases[phaseIndex].key}.title`, { defaultValue: phases[phaseIndex].titleFallback })} ({phaseIndex + 1}/{phases.length})
                  </p>
                </div>

                <div className="flex items-center justify-center">
                  {phaseState === 'countdown' && (
                    <span className="text-8xl font-black text-white drop-shadow-[0_4px_8px_rgba(0,0,0,0.7)]">{countdown}</span>
                  )}
                  {phaseState === 'verifying' && (
                    <div className="bg-card/90 rounded-2xl px-8 py-5 text-center backdrop-blur shadow-2xl">
                      <Loader2 className="w-10 h-10 animate-spin text-blue-600 mx-auto mb-2" />
                      <p className="text-sm font-bold text-foreground">{t('faceEnrollment.verifyingFace')}</p>
                    </div>
                  )}
                  {phaseState === 'success' && (
                    <div className="bg-emerald-500/90 rounded-2xl px-8 py-5 text-center backdrop-blur shadow-2xl">
                      <CheckCircle className="w-10 h-10 text-white mx-auto mb-2" />
                      <p className="text-sm font-bold text-white">{t('faceEnrollment.success')}</p>
                    </div>
                  )}
                  {phaseState === 'failed' && (
                    <div className="bg-rose-500/90 rounded-2xl px-8 py-5 text-center backdrop-blur shadow-2xl">
                      <XCircle className="w-10 h-10 text-white mx-auto mb-2" />
                      <p className="text-sm font-bold text-white">{t('faceEnrollment.failed')}</p>
                    </div>
                  )}
                </div>

                <div className="bg-black/50 backdrop-blur text-white px-6 py-3 rounded-2xl shadow-lg border border-white/20 text-center">
                  <p className="text-sm font-medium">{t(`faceEnrollment.phases.${phases[phaseIndex].key}.desc`, { defaultValue: phases[phaseIndex].descFallback })}</p>
                </div>
              </div>
            )}
          </div>

          {/* Progress bar */}
          <div className="flex gap-2 justify-center">
            {phases.map((p, idx) => (
              <div key={p.key} className="flex flex-col items-center gap-1">
                <div className={`w-14 h-2 rounded-full transition-all duration-300 ${
                  idx < capturedImages.length ? 'bg-emerald-500' : 
                  idx === phaseIndex ? 'bg-blue-500 animate-pulse' : 'bg-border'
                }`} />
                <span className="text-[9px] text-foreground/50 font-medium">{t(`faceEnrollment.${p.key}`, { defaultValue: p.shortFallback })}</span>
              </div>
            ))}
          </div>

          <canvas ref={canvasRef} className="hidden" />

          {/* Controls */}
          <div className="flex flex-wrap gap-2.5">
            {!cameraActive ? (
              <button
                type="button"
                onClick={startCamera}
                className="px-4 py-2 bg-primary text-primary-foreground rounded-xl text-xs font-bold hover:bg-primary-dark transition-all inline-flex items-center gap-2 shadow-2xs cursor-pointer"
              >
                <Camera className="w-4 h-4" /> {t('faceEnrollment.activateCameraBtn')}
              </button>
            ) : (
              <>
                {phaseState === 'idle' && enrollmentStatus !== 'processing' && enrollmentStatus !== 'success' && (
                  <button
                    type="button"
                    onClick={startSequence}
                    disabled={!selectedEmployee}
                    className="px-4 py-2 bg-primary text-primary-foreground rounded-xl text-xs font-bold hover:bg-primary-dark transition-all disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2 shadow-2xs cursor-pointer"
                  >
                    <Upload className="w-4 h-4" /> {t('faceEnrollment.startGuideBtn')}
                  </button>
                )}
                {phaseState === 'failed' && (
                  <button
                    type="button"
                    onClick={retryPhase}
                    className="px-4 py-2 bg-amber-600 text-white rounded-xl text-xs font-bold hover:bg-amber-700 transition-all inline-flex items-center gap-2 shadow-2xs cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" /> {t('faceEnrollment.retryPhaseBtn')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-4 py-2 bg-secondary border border-border text-foreground rounded-xl text-xs font-semibold hover:bg-secondary/80 transition-all cursor-pointer"
                >
                  {t('faceEnrollment.deactivateCameraBtn')}
                </button>
              </>
            )}
          </div>

          {/* Status */}
          {enrollmentStatus === 'processing' && (
            <div className="flex items-center gap-3 bg-blue-50 border border-blue-100 rounded-lg p-4 text-sm text-blue-800">
              <Loader2 className="w-5 h-5 animate-spin shrink-0" /> {t('faceEnrollment.savingEmbedding')}
            </div>
          )}
          {enrollmentStatus === 'success' && (
            <div className="flex items-center gap-3 bg-green-50 border border-green-200 rounded-lg p-4 text-sm text-green-800">
              <CheckCircle className="w-5 h-5 shrink-0" /> {t('faceEnrollment.successRegistration', { name: selectedEmployee?.name })}
            </div>
          )}
          {errorMsg && (
            <div className="flex items-center gap-3 bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-800">
              <XCircle className="w-5 h-5 shrink-0" /> {errorMsg}
            </div>
          )}

          {/* Captured thumbnails */}
          {capturedImages.length > 0 && (
            <div>
              <p className="text-xs text-foreground/70 mb-2 font-medium">{t('faceEnrollment.verifiedPhotos', { count: capturedImages.length, total: phases.length })}</p>
              <div className="flex gap-2 flex-wrap">
                {capturedImages.map((img, i) => (
                  <div key={i} className="relative">
                    <img src={img} alt={t(`faceEnrollment.phases.${phases[i]?.key}.title`, { defaultValue: phases[i]?.titleFallback })} className="w-16 h-16 rounded-lg object-cover border-2 border-emerald-400 shadow-sm" />
                    <div className="absolute -top-1 -right-1 bg-emerald-500 rounded-full w-4 h-4 flex items-center justify-center">
                      <CheckCircle className="w-3 h-3 text-white" />
                    </div>
                    <div className="absolute bottom-0 inset-x-0 bg-black/60 text-[8px] text-white text-center py-0.5 rounded-b-lg">
                      {t(`faceEnrollment.phases.${phases[i]?.key}.title`, { defaultValue: phases[i]?.titleFallback })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default FaceEnrollment;
