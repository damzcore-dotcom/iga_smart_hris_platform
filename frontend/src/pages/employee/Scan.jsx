import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { attendanceAPI, authAPI, settingsAPI } from '../../services/api';

const getDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371e3; // metres
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c; // in metres
};
import { 
  ChevronLeft, 
  ShieldCheck,
  Loader2,
  CheckCircle2,
  ScanFace,
  XCircle
} from 'lucide-react';
import { verifyRealLocation } from '../../utils/geoUtils';
import Webcam from 'react-webcam';
import { loadFaceModels, faceapi, areModelsLoaded } from '../../utils/faceModelLoader';
import { encryptData, decryptData } from '../../utils/cryptoUtils';

const Scan = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isCheckOut = searchParams.get('mode') === 'check-out';

  const queryClient = useQueryClient();
  const [scanStatus, setScanStatus] = useState('loading'); // loading, ready, detecting, verifying, success, error
  const [error, setError] = useState(null);
  const [statusText, setStatusText] = useState('Memuat model wajah...');
  
  const coordsRef = useRef(null);
  const [modelsReady, setModelsReady] = useState(false);
  const [gpsReady, setGpsReady] = useState(false);
  const [geofenceStatus, setGeofenceStatus] = useState({ checked: false, isInside: false, distance: null, name: '', radius: 100 });

  // Face guide
  const [faceGuideStatus, setFaceGuideStatus] = useState('none');
  const webcamRef = useRef(null);
  const faceGuideRef = useRef(null);
  const stableCountRef = useRef(0);
  const autoCaptureTriggeredRef = useRef(false);
  const boxHistoryRef = useRef([]);
  const lastImageSrcRef = useRef(null);

  // Blink Detection Refs and State
  const [blinkStatus, setBlinkStatus] = useState('waiting'); // waiting, detected
  const blinkDetectedRef = useRef(false);
  const wasEyesOpenRef = useRef(false);
  const consecutiveClosedRef = useRef(0);
  const loopCountRef = useRef(0);
  const earBaselineRef = useRef(0); // baseline EAR mata terbuka (adaptif per individu/pencahayaan)
  const scanStartTimeRef = useRef(0); // timestamp mulai liveness (timeout berbasis waktu)

  const user = authAPI.getStoredUser();
  const empId = user?.employee?.id;
  const isGeofenceBlocked = !isCheckOut && geofenceStatus.checked && !geofenceStatus.isInside;

  const getGuideMessage = () => {
    if (faceGuideStatus !== 'detected') return t('employee.scanPage.guideAlign', 'Arahkan wajah ke lingkaran');
    return t('employee.scanPage.guideVerified', 'Wajah terdeteksi! Tahan posisi...');
  };

  const translateStatusText = (text) => {
    if (!text) return '';
    if (text === 'Memuat model wajah...') return t('employee.scanPage.loadingModels', 'Memuat model wajah...');
    if (text === 'Memverifikasi lokasi GPS...') return t('employee.scanPage.verifyingGps', 'Memverifikasi lokasi GPS...');
    if (text === 'Arahkan wajah Anda ke kamera') return t('employee.scanPage.alignFace', 'Arahkan wajah Anda ke kamera');
    if (text === 'Memverifikasi wajah...') return t('employee.scanPage.verifyingFace', 'Memverifikasi wajah...');
    if (text === 'Wajah terverifikasi! Mencatat kehadiran...') return t('employee.scanPage.faceVerifiedRecording', 'Wajah terverifikasi! Mencatat kehadiran...');
    if (text === 'Menganalisis wajah...') return t('employee.scanPage.analyzingFace', 'Menganalisis wajah...');
    if (text === 'Berhasil!') return t('common.success', 'Berhasil!');
    if (text.includes('Offline!')) {
      return t('employee.scanPage.offlineSaved', 'Offline! Absen disimpan di HP. Segera dapatkan sinyal agar data terkirim otomatis.');
    }
    return text;
  };

  const translateError = (err) => {
    if (!err) return '';
    if (err.includes('Gagal memuat model wajah')) return t('employee.scanPage.errorLoadModels', 'Gagal memuat model wajah. Coba muat ulang halaman.');
    if (err.includes('Wajah tidak cocok dengan akun Anda')) {
      const match = err.match(/\(Terdeteksi:\s*(.*?)\)/);
      const name = match ? match[1] : 'Unknown';
      return t('employee.scanPage.faceMismatch', 'Wajah tidak cocok dengan akun Anda! (Terdeteksi: {{name}})', { name });
    }
    if (err.includes('Wajah tidak dikenali dalam sistem')) return t('employee.scanPage.faceNotRecognized', 'Wajah tidak dikenali dalam sistem.');
    if (err.includes('Gagal memverifikasi wajah')) return t('employee.scanPage.failedVerifyFace', 'Gagal memverifikasi wajah.');
    if (err.includes('Wajah tidak terdeteksi')) return t('employee.scanPage.faceNotDetected', 'Wajah tidak terdeteksi. Pastikan posisi wajah di tengah frame.');
    if (err.includes('Gagal memindai wajah')) return t('employee.scanPage.failedScanFace', 'Gagal memindai wajah.');
    if (err.includes('Verifikasi Liveness Gagal')) return t('employee.scanPage.livenessFailed', 'Waktu verifikasi habis. Pastikan wajah berada di dalam lingkaran.');
    if (err.includes('Gagal memproses absensi')) return t('employee.scanPage.failedProcessAttendance', 'Gagal memproses absensi.');
    if (err === 'Cabang ditugaskan tidak ditemukan') return t('employee.scanPage.noAssignedBranch', 'Cabang ditugaskan tidak ditemukan');
    return err;
  };

  const syncOfflineData = async () => {
    const rawPending = localStorage.getItem('pending_sync');
    if (!rawPending) return;

    try {
      let pending = [];
      const secret = sessionStorage.getItem('accessToken') || 'fallback-secret';
      try {
        const decryptedStr = await decryptData(rawPending, secret);
        pending = JSON.parse(decryptedStr);
      } catch (err) {
        console.error('Failed to decrypt pending sync data:', err);
        try {
          pending = JSON.parse(rawPending);
        } catch {
          localStorage.removeItem('pending_sync');
          return;
        }
      }

      if (pending.length === 0) return;

      console.log(`Syncing ${pending.length} offline attendance records...`);
      const remaining = [];

      for (const record of pending) {
        try {
          if (record.type === 'IN') {
            await attendanceAPI.checkIn(
              record.employeeId,
              record.mode,
              record.lat,
              record.lng,
              record.accuracy,
              record.timestamp,
              record.photoData
            );
          } else {
            await attendanceAPI.checkOut(
              record.employeeId,
              record.photoData,
              record.lat,
              record.lng
            );
          }
        } catch (err) {
          console.error('Failed to sync record:', err);
          remaining.push(record);
        }
      }

      if (remaining.length > 0) {
        const encrypted = await encryptData(JSON.stringify(remaining), secret);
        localStorage.setItem('pending_sync', encrypted);
      } else {
        localStorage.removeItem('pending_sync');
        console.log('All offline attendance records synced successfully!');
      }
    } catch (err) {
      console.error('Sync offline data error:', err);
    }
  };

  // Auto-sync when online
  useEffect(() => {
    if (navigator.onLine) {
      syncOfflineData();
    }

    const handleOnline = () => {
      syncOfflineData();
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  // 1. Load face models on mount
  useEffect(() => {
    loadFaceModels()
      .then(() => {
        setModelsReady(true);
        setStatusText('Memverifikasi lokasi GPS...');
      })
      .catch(err => {
        console.error('Model load failed:', err);
        setScanStatus('error');
        setError('Gagal memuat model wajah. Coba muat ulang halaman.');
      });
  }, []);

  // 2. Get GPS location on mount
  useEffect(() => {
    verifyRealLocation(
      (position) => {
        const { accuracy, latitude, longitude } = position.coords;
        coordsRef.current = { lat: latitude, lng: longitude, accuracy, timestamp: position.timestamp };
        setGpsReady(true);
      },
      (err) => {
        console.warn('GPS error:', err.message);
        // For check-out, GPS is optional — proceed anyway
        if (isCheckOut) {
          setGpsReady(true);
        } else {
          setScanStatus('error');
          setError(err.message);
        }
      }
    );
  }, [isCheckOut]);

  // 3. When both models + GPS are ready → activate camera
  useEffect(() => {
    if (modelsReady && gpsReady) {
      setScanStatus('ready');
      setStatusText('Arahkan wajah Anda ke kamera');
    }
  }, [modelsReady, gpsReady]);

  // Geofence check
  useEffect(() => {
    if (gpsReady && coordsRef.current) {
      Promise.all([
        settingsAPI.getLocations(),
        authAPI.getMe().catch(() => null)
      ])
        .then(([locRes, meRes]) => {
          let locations = locRes.data || [];
          const currentUser = meRes?.user || user;
          
          if (locations.length === 0) {
            setGeofenceStatus({ checked: true, isInside: true, distance: 0, name: 'Tanpa batas', radius: 0 });
            return;
          }
          
          // Filter locations based on employee's assigned branches (locationId)
          const assignedLocationIds = currentUser?.employee?.locationId
            ? currentUser.employee.locationId.split(',').map(x => x.trim()).filter(Boolean)
            : [];
            
          if (assignedLocationIds.length > 0) {
            locations = locations.filter(loc => assignedLocationIds.includes(String(loc.id)));
          }
          
          if (locations.length === 0) {
            setGeofenceStatus({ 
              checked: true, 
              isInside: false, 
              distance: Infinity, 
              name: 'Cabang ditugaskan tidak ditemukan', 
              radius: 0 
            });
            return;
          }

          let isInside = false;
          let nearestDist = Infinity;
          let matchedLoc = null;

          const myLat = coordsRef.current.lat;
          const myLng = coordsRef.current.lng;

          // Toleransi akurasi GPS: tambahkan sebagian ketidakpastian akurasi ke radius agar
          // pengguna yang benar-benar di dalam area tidak tertolak saat akurasi browser menurun.
          const toleranceCap = currentUser?.attendanceConfig?.gpsAccuracyTolerance ?? 75;
          const gpsTolerance = Math.min(coordsRef.current.accuracy || 0, toleranceCap);

          for (const loc of locations) {
            const dist = getDistance(myLat, myLng, parseFloat(loc.lat), parseFloat(loc.lng));
            if (dist <= loc.radius + gpsTolerance) {
              isInside = true;
              matchedLoc = loc;
              nearestDist = dist;
              break;
            }
            if (dist < nearestDist) {
              nearestDist = dist;
              matchedLoc = loc;
            }
          }

          setGeofenceStatus({
            checked: true,
            isInside,
            distance: Math.round(nearestDist),
            name: matchedLoc?.name || 'Kantor',
            radius: matchedLoc?.radius || 100
          });
        })
        .catch(err => {
          console.error('Failed to load locations for geofencing check:', err);
        });
    }
  }, [gpsReady]);

  // Attendance mutation
  const mutation = useMutation({
    mutationFn: async () => {
      const snap = lastImageSrcRef.current;
      
      // Offline Mode Fallback
      if (!navigator.onLine) {
        const rawPending = localStorage.getItem('pending_sync');
        let pending = [];
        const secret = sessionStorage.getItem('accessToken') || 'fallback-secret';

        if (rawPending) {
          try {
            const decryptedStr = await decryptData(rawPending, secret);
            pending = JSON.parse(decryptedStr);
          } catch (err) {
            try {
              pending = JSON.parse(rawPending);
            } catch {
              pending = [];
            }
          }
        }

        const c = coordsRef.current;
        pending.push({
          type: isCheckOut ? 'OUT' : 'IN',
          employeeId: empId,
          mode: 'Face ID',
          lat: c?.lat,
          lng: c?.lng,
          accuracy: c?.accuracy,
          timestamp: c?.timestamp || Date.now(),
          photoData: snap
        });

        const encrypted = await encryptData(JSON.stringify(pending), secret);
        localStorage.setItem('pending_sync', encrypted);
        return { message: 'Offline! Absen disimpan di HP. Segera dapatkan sinyal agar data terkirim otomatis.', offline: true };
      }

      if (isCheckOut) {
        const c = coordsRef.current;
        return attendanceAPI.checkOut(empId, snap, c?.lat, c?.lng);
      } else {
        const c = coordsRef.current;
        return attendanceAPI.checkIn(empId, 'Face ID', c?.lat, c?.lng, c?.accuracy, c?.timestamp, snap);
      }
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['today-attendance'] });
      setScanStatus('success');
      setStatusText(data.message || 'Berhasil!');
      setTimeout(() => navigate('/employee'), 2000);
    },
    onError: (err) => {
      setScanStatus('error');
      setError(err.message || 'Gagal memproses absensi.');
    },
  });

  // Face verification
  const doVerify = async (descriptorArray) => {
    setScanStatus('verifying');
    setStatusText('Memverifikasi wajah...');
    try {
      const result = await authAPI.verifyFace(descriptorArray);
      if (result.success) {
        if (result.user?.employee?.id === empId) {
          setStatusText('Wajah terverifikasi! Mencatat kehadiran...');
          mutation.mutate();
        } else {
          setScanStatus('error');
          setError('Wajah tidak cocok dengan akun Anda! (Terdeteksi: ' + (result.user?.employee?.name || 'Unknown') + ')');
        }
      } else {
        setScanStatus('error');
        setError(result.message || 'Wajah tidak dikenali dalam sistem.');
      }
    } catch (err) {
      console.error('Verify error:', err);
      setScanStatus('error');
      setError(err.message || 'Gagal memverifikasi wajah.');
    }
  };

  // Capture & detect face
  const capture = useCallback(async () => {
    if (!webcamRef.current || !areModelsLoaded()) return;

    const imageSrc = webcamRef.current.getScreenshot();
    if (!imageSrc) return;
    lastImageSrcRef.current = imageSrc;

    setScanStatus('detecting');
    setStatusText('Menganalisis wajah...');
    setError(null);

    try {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.src = imageSrc;
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Failed to load image'));
      });

      const detection = await faceapi
        .detectSingleFace(img, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.35 }))
        .withFaceLandmarks()
        .withFaceDescriptor();
      
      if (detection) {
        doVerify(Array.from(detection.descriptor));
      } else {
        setScanStatus('error');
        setError('Wajah tidak terdeteksi. Pastikan posisi wajah di tengah frame.');
      }
    } catch (err) {
      console.error('Capture error:', err);
      setScanStatus('error');
      setError(err.message || 'Gagal memindai wajah.');
    }
  }, [empId]);

  // Real-time face guide: active blink liveness check + auto-capture
  useEffect(() => {
    if (scanStatus !== 'ready' || !modelsReady || isGeofenceBlocked) {
      if (faceGuideRef.current) clearInterval(faceGuideRef.current);
      faceGuideRef.current = null;
      return;
    }

    autoCaptureTriggeredRef.current = false;
    stableCountRef.current = 0;
    blinkDetectedRef.current = false;
    wasEyesOpenRef.current = false;
    consecutiveClosedRef.current = 0;
    loopCountRef.current = 0;
    earBaselineRef.current = 0;
    scanStartTimeRef.current = Date.now();
    setBlinkStatus('waiting');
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

        // Fetch face
        // inputSize: 224 balances speed and face tracking
        const detection = await faceapi
          .detectSingleFace(img, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.2 }));
        
        if (detection) {
          setFaceGuideStatus('detected');
          loopCountRef.current++;

          // Timeout berbasis waktu (25 detik)
          if (Date.now() - scanStartTimeRef.current > 25000) {
            console.warn('[Liveness] Verification timeout');
            setScanStatus('error');
            setError('Verifikasi Liveness Gagal: Waktu habis. Pastikan wajah berada di dalam lingkaran.');
            clearInterval(faceGuideRef.current);
            faceGuideRef.current = null;
            return;
          }
          
          const box = detection.box || (detection.detection && detection.detection.box) || detection.relativeBox;
          if (box) {
            boxHistoryRef.current.push({ x: box.x, y: box.y, w: box.width, h: box.height });
            if (boxHistoryRef.current.length > 5) boxHistoryRef.current.shift();
          }

          stableCountRef.current++;

          // 1. Check if face is stable (micro-jitters check for passive anti-spoofing)
          let isCompletelyStatic = true;
          if (boxHistoryRef.current.length >= 5) {
            const hist = boxHistoryRef.current;
            for (let i = 1; i < hist.length; i++) {
              const diffX = Math.abs(hist[i].x - hist[i-1].x);
              const diffY = Math.abs(hist[i].y - hist[i-1].y);
              const diffW = Math.abs(hist[i].w - hist[i-1].w);
              if (diffX >= 2 || diffY >= 2 || diffW >= 2) {
                isCompletelyStatic = false;
                break;
              }
            }
          } else {
            isCompletelyStatic = false;
          }

          if (isCompletelyStatic && stableCountRef.current >= 12) {
            console.warn('[Liveness] Static face detected. Box history:', boxHistoryRef.current);
            setScanStatus('error');
            setError('Anti-Spoofing: Wajah terdeteksi statis. Coba gerakkan kepala sedikit, pastikan wajah Anda asli.');
            clearInterval(faceGuideRef.current);
            faceGuideRef.current = null;
            return;
          }

          // 2. Trigger capture when stable
          if (stableCountRef.current >= 4 && !autoCaptureTriggeredRef.current) {
            autoCaptureTriggeredRef.current = true;
            clearInterval(faceGuideRef.current);
            faceGuideRef.current = null;
            capture();
          }
        } else {
          setFaceGuideStatus('not-detected');
          stableCountRef.current = 0;
          boxHistoryRef.current = [];
          consecutiveClosedRef.current = 0;
          wasEyesOpenRef.current = false;
        }
      } catch (err) {
        console.error('Guide check error:', err);
      } finally {
        isProcessing = false;
      }
    }, 120);

    return () => {
      if (faceGuideRef.current) clearInterval(faceGuideRef.current);
    };
  }, [scanStatus, modelsReady, capture, isGeofenceBlocked]);

  const resetScan = () => {
    setScanStatus('ready');
    setError(null);
    setStatusText('Arahkan wajah Anda ke kamera');
    setFaceGuideStatus('none');
    stableCountRef.current = 0;
    autoCaptureTriggeredRef.current = false;
    blinkDetectedRef.current = false;
    wasEyesOpenRef.current = false;
    consecutiveClosedRef.current = 0;
    loopCountRef.current = 0;
    earBaselineRef.current = 0;
    scanStartTimeRef.current = Date.now();
    setBlinkStatus('waiting');
  };

  // Determine border color for the face frame
  const getBorderColor = () => {
    if (scanStatus === 'success') return 'border-emerald-400 shadow-[0_0_30px_rgba(16,185,129,0.4)]';
    if (scanStatus === 'error') return 'border-red-400 shadow-[0_0_30px_rgba(239,68,68,0.4)]';
    if (scanStatus === 'detecting' || scanStatus === 'verifying') return 'border-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.3)]';
    if (faceGuideStatus === 'detected') return 'border-blue-400 shadow-[0_0_20px_rgba(96,165,250,0.3)]';
    return 'border-white/20';
  };

  const cameraActive = scanStatus === 'ready' || scanStatus === 'detecting' || scanStatus === 'verifying';

  return (
    <div className="fixed inset-0 flex flex-col font-sans bg-slate-900">
      {/* Header */}
      <div className="relative z-20 px-4 pt-4 pb-2 flex items-center justify-between bg-gradient-to-b from-black/50 to-transparent">
        <button 
          onClick={() => navigate('/employee')}
          className="w-9 h-9 flex items-center justify-center bg-card/10 backdrop-blur-sm border border-white/20 hover:bg-card/20 rounded-xl transition-all"
        >
          <ChevronLeft className="w-5 h-5 text-white" />
        </button>
        <div className="flex flex-col items-center">
          <span className="text-[9px] font-semibold uppercase tracking-wider text-blue-400 mb-0.5">{t('employee.scanPage.biometricScan')}</span>
          <span className="font-bold text-sm text-white tracking-tight">
            {isCheckOut ? t('employee.scanPage.titleCheckOut') : t('employee.scanPage.titleCheckIn')}
          </span>
        </div>
        <div className="w-9 h-9 flex items-center justify-center bg-emerald-500/20 backdrop-blur-sm border border-emerald-400/30 rounded-xl">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
        </div>
      </div>

      {/* Camera Area - fills remaining space */}
      <div className="flex-1 relative">
        {/* Webcam - always try to render when camera should be active */}
        {cameraActive && !isGeofenceBlocked && (
          <Webcam
            audio={false}
            ref={webcamRef}
            screenshotFormat="image/jpeg"
            screenshotQuality={0.92}
            videoConstraints={{ facingMode: "user", width: 640, height: 480, frameRate: 30 }}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}

        {isGeofenceBlocked && (
          <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center p-6 text-center space-y-4 z-30">
            <div className="w-16 h-16 bg-rose-500/10 rounded-full flex items-center justify-center border border-rose-500/20 text-rose-500">
              <XCircle className="w-8 h-8" />
            </div>
            <h3 className="text-white font-bold text-lg">{t('employee.scanPage.outOfRadius')}</h3>
            <p className="text-foreground/50 text-sm max-w-xs leading-relaxed">
              {t('employee.scanPage.outOfRadiusDesc', { distance: geofenceStatus.distance, name: geofenceStatus.name, radius: geofenceStatus.radius })}
            </p>
            <p className="text-foreground/70 text-xs italic">
              {t('employee.scanPage.outOfRadiusHint')}
            </p>
          </div>
        )}

        {/* Loading state */}
        {scanStatus === 'loading' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900">
            <div className="w-20 h-20 bg-slate-800 rounded-full flex items-center justify-center mb-5 border border-slate-700">
              <ScanFace className="w-10 h-10 text-blue-400" />
            </div>
            <Loader2 className="w-8 h-8 text-blue-400 animate-spin mb-3" />
            <p className="text-white/70 text-sm font-medium">{translateStatusText(statusText)}</p>
          </div>
        )}

        {/* Dark overlay with face-shaped (elliptical) cutout */}
        {cameraActive && !isGeofenceBlocked && (
          <div className="absolute inset-0 pointer-events-none" style={{
            background: 'radial-gradient(ellipse 42% 32% at 50% 42%, transparent 68%, rgba(0,0,0,0.7) 100%)'
          }}></div>
        )}

        {/* Face Target Oval — proporsi wajah (lebih tinggi dari lebar) */}
        {cameraActive && !isGeofenceBlocked && (
          <div className={`absolute top-[42%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[72vw] h-[50vh] max-w-[380px] max-h-[520px] border-[3px] rounded-[50%] transition-all duration-500 pointer-events-none ${getBorderColor()}`}></div>
        )}

        {/* Success Overlay */}
        {scanStatus === 'success' && (
          <div className="absolute inset-0 bg-slate-900/85 backdrop-blur-sm flex flex-col items-center justify-center z-20">
            <CheckCircle2 className="w-20 h-20 text-emerald-400 mb-4" />
            <p className="text-emerald-400 font-bold text-xl mb-1">{t('employee.scanPage.verified')}</p>
            <p className="text-white/60 text-sm">{translateStatusText(statusText)}</p>
          </div>
        )}

        {/* Error Overlay */}
        {scanStatus === 'error' && (
          <div className="absolute inset-0 bg-slate-900/90 backdrop-blur-sm flex flex-col items-center justify-center z-20 px-8">
            <div className="w-16 h-16 bg-red-500/20 rounded-full flex items-center justify-center mb-4 border border-red-400/30">
              <XCircle className="w-8 h-8 text-red-400" />
            </div>
            <p className="text-white font-bold text-lg mb-2 text-center">{t('employee.scanPage.failed')}</p>
            <p className="text-white/60 text-sm text-center mb-6 leading-relaxed">{translateError(error)}</p>
            <div className="flex flex-col items-center gap-3">
              {/* Lupa finger masuk → arahkan ke form Koreksi */}
              {error && /koreksi|check-?in/i.test(error) && (
                <button
                  onClick={() => navigate('/employee/correction')}
                  className="bg-amber-500 hover:bg-amber-600 text-white px-8 py-3 rounded-xl text-sm font-bold transition-colors"
                >
                  {t('employee.scanPage.applyCorrection')}
                </button>
              )}
              <button
                onClick={resetScan}
                className="bg-card/10 hover:bg-card/20 text-white px-8 py-3 rounded-xl text-sm font-semibold transition-colors border border-white/10"
              >
                {t('employee.scanPage.tryAgain')}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Status Bar */}
      <div className="relative z-20 px-6 py-5 bg-gradient-to-t from-black/80 to-transparent">
        {/* Geofencing Visual Feedback */}
        {geofenceStatus.checked && (
          <div className={`flex items-center justify-center gap-2 mb-3 py-1.5 px-4 rounded-full w-fit mx-auto border backdrop-blur-md text-[10px] font-bold uppercase tracking-wider ${
            geofenceStatus.isInside 
              ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-400' 
              : 'bg-rose-500/20 border-rose-500/30 text-rose-400 animate-pulse'
          }`}>
            <span className={`w-1.5 h-1.5 rounded-full ${geofenceStatus.isInside ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.8)] animate-ping'}`}></span>
            <span>
              {geofenceStatus.isInside 
                ? t('employee.scanPage.insideArea', { name: geofenceStatus.name }) 
                : t('employee.scanPage.outsideArea', { distance: geofenceStatus.distance, name: geofenceStatus.name, radius: geofenceStatus.radius })
              }
            </span>
          </div>
        )}

        {/* Face guide indicator */}
        {scanStatus === 'ready' && (
          <div className="flex items-center justify-center gap-2 mb-3">
            <span className={`w-2 h-2 rounded-full ${
              faceGuideStatus === 'detected' 
                ? 'bg-emerald-400' 
                : 'bg-amber-400'
            }`}></span>
            <span className="text-white/80 text-xs font-medium">
              {getGuideMessage()}
            </span>
          </div>
        )}

        {(scanStatus === 'detecting' || scanStatus === 'verifying') && (
          <div className="flex items-center justify-center gap-2 mb-3">
            <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />
            <span className="text-white/80 text-xs font-medium">{translateStatusText(statusText)}</span>
          </div>
        )}

        {scanStatus === 'loading' && (
          <div className="flex items-center justify-center gap-2 mb-3">
            <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />
            <span className="text-white/60 text-xs font-medium">{translateStatusText(statusText)}</span>
          </div>
        )}

        <button 
          onClick={() => navigate('/employee')}
          className="w-full bg-card/10 hover:bg-card/15 backdrop-blur-sm text-white/80 py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 border border-white/10 active:scale-[0.98] transition-all"
        >
          <ChevronLeft className="w-4 h-4" />
          {t('employee.scanPage.back')}
        </button>
      </div>
    </div>
  );
};

export default Scan;
