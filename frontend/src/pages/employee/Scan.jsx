import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { attendanceAPI, authAPI, settingsAPI } from '../../services/api';
import {
  ChevronLeft,
  ShieldCheck,
  Loader2,
  CheckCircle2,
  ScanFace,
  XCircle,
  RefreshCw,
  MapPin,
  Eye
} from 'lucide-react';
import {
  acquireAccurateLocation,
  getDistanceMeters,
  computeEffectiveRadius,
  DEFAULT_MAX_GPS_ACCURACY,
  DEFAULT_GPS_ACCURACY_TOLERANCE
} from '../../utils/geoUtils';
import Webcam from 'react-webcam';
import { loadFaceModels, faceapi, areModelsLoaded } from '../../utils/faceModelLoader';
import { encryptData, decryptData } from '../../utils/cryptoUtils';

const pointDist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const calcEyeAspectRatio = (eyePts) => {
  if (!eyePts || eyePts.length < 6) return 0.3;
  const v1 = pointDist(eyePts[1], eyePts[5]);
  const v2 = pointDist(eyePts[2], eyePts[4]);
  const h = pointDist(eyePts[0], eyePts[3]);
  return h > 0 ? (v1 + v2) / (2 * h) : 0.3;
};

const getGpsQualityBadge = (accuracy) => {
  if (!Number.isFinite(accuracy)) return { label: 'GPS --', cls: 'bg-slate-700/70 border-white/15 text-white/70', dot: 'bg-slate-400' };
  if (accuracy <= 25) return { label: `GPS ±${Math.round(accuracy)}m`, cls: 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300', dot: 'bg-emerald-400' };
  if (accuracy <= 80) return { label: `GPS ±${Math.round(accuracy)}m`, cls: 'bg-amber-500/20 border-amber-400/40 text-amber-300', dot: 'bg-amber-400' };
  return { label: `GPS ±${Math.round(accuracy)}m`, cls: 'bg-rose-500/20 border-rose-400/40 text-rose-300', dot: 'bg-rose-400' };
};

const Scan = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isCheckOut = searchParams.get('mode') === 'check-out';

  const queryClient = useQueryClient();
  const [scanStatus, setScanStatus] = useState('loading'); // loading, ready, detecting, verifying, success, error
  const [error, setError] = useState(null);
  const [statusText, setStatusText] = useState(() => t('employee.scanPage.loadingModelsConfig', 'Memuat model wajah & konfigurasi...'));

  const coordsRef = useRef(null);
  const gpsCancelRef = useRef(null);
  const [modelsReady, setModelsReady] = useState(false);
  const [configReady, setConfigReady] = useState(false);
  const [gpsReady, setGpsReady] = useState(false);
  const [isRefreshingGps, setIsRefreshingGps] = useState(false);
  const [gpsSampleInfo, setGpsSampleInfo] = useState(null);
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [gpsError, setGpsError] = useState(null);

  const [attendanceConfig, setAttendanceConfig] = useState({
    maxGpsAccuracy: DEFAULT_MAX_GPS_ACCURACY,
    gpsAccuracyTolerance: DEFAULT_GPS_ACCURACY_TOLERANCE,
    strictGeofencing: false,
    geofenceOnCheckOut: true,
    livenessDetection: true,
  });
  const [allowedLocations, setAllowedLocations] = useState([]);
  const [geofenceStatus, setGeofenceStatus] = useState({
    checked: false,
    isInside: true,
    distance: null,
    name: '',
    radius: 100,
    effectiveRadius: 100,
  });

  // Face guide & Quality Gate
  const [faceGuideStatus, setFaceGuideStatus] = useState('none'); // none, not-detected, too-far, off-center, detected
  const webcamRef = useRef(null);
  const faceGuideRef = useRef(null);
  const stableCountRef = useRef(0);
  const autoCaptureTriggeredRef = useRef(false);
  const boxHistoryRef = useRef([]);
  const lastImageSrcRef = useRef(null);

  // Active Blink Liveness Refs and State
  const [blinkStatus, setBlinkStatus] = useState('waiting'); // waiting, eyes-closed, detected
  const blinkDetectedRef = useRef(false);
  const wasEyesOpenRef = useRef(false);
  const eyesClosedSeenRef = useRef(false);
  const earBaselineSamplesRef = useRef([]);
  const earBaselineRef = useRef(0.29);
  const scanStartTimeRef = useRef(0);

  const user = authAPI.getStoredUser();
  const [resolvedEmpId, setResolvedEmpId] = useState(user?.employee?.id || null);
  const [faceNotEnrolled, setFaceNotEnrolled] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const empId = resolvedEmpId;

  const isGeofenceRequired = attendanceConfig.strictGeofencing && (!isCheckOut || attendanceConfig.geofenceOnCheckOut);
  const isGeofenceBlocked = isGeofenceRequired && geofenceStatus.checked && !geofenceStatus.isInside;
  const isGpsBlocked = isGeofenceRequired && !!gpsError;
  const livenessRequired = attendanceConfig.livenessDetection !== false;

  const getGuideMessage = () => {
    if (faceGuideStatus === 'too-far') return t('employee.scanPage.moveCloser', 'Dekatkan wajah Anda ke kamera');
    if (faceGuideStatus === 'off-center') return t('employee.scanPage.centerFace', 'Posisikan wajah tepat di tengah lingkaran');
    if (faceGuideStatus !== 'detected') return t('employee.scanPage.guideAlign', 'Arahkan wajah ke lingkaran');
    if (livenessRequired) {
      if (blinkStatus === 'detected') return t('employee.scanPage.blinkVerified', 'Kedipan terverifikasi! Memproses...');
      if (blinkStatus === 'eyes-closed') return t('employee.scanPage.eyesClosed', 'Mata tertutup... silakan buka kembali');
      return t('employee.scanPage.blinkNow', 'Wajah pas! Silakan KEDIPKAN MATA 1x');
    }
    return t('employee.scanPage.guideVerified', 'Wajah terdeteksi! Tahan posisi...');
  };

  const evaluateGeofence = useCallback((coords, locs, cfg) => {
    if (!coords) {
      setGeofenceStatus({ checked: false, isInside: !isGeofenceRequired, distance: null, name: '', radius: 100, effectiveRadius: 100 });
      return;
    }
    if (!locs || locs.length === 0) {
      setGeofenceStatus({ checked: true, isInside: true, distance: 0, name: 'Tanpa batas', radius: 0, effectiveRadius: 0 });
      return;
    }

    let isInside = false;
    let nearestDist = Infinity;
    let matchedLoc = null;
    let matchedEffRadius = 100;

    for (const loc of locs) {
      const dist = getDistanceMeters(coords.lat, coords.lng, parseFloat(loc.lat), parseFloat(loc.lng));
      const { effectiveRadius } = computeEffectiveRadius(loc.radius, coords.accuracy || 0, cfg.gpsAccuracyTolerance);
      if (dist <= effectiveRadius) {
        if (!isInside || dist < nearestDist) {
          isInside = true;
          matchedLoc = loc;
          nearestDist = dist;
          matchedEffRadius = Math.round(effectiveRadius);
        }
      } else if (!isInside && dist < nearestDist) {
        nearestDist = dist;
        matchedLoc = loc;
        matchedEffRadius = Math.round(effectiveRadius);
      }
    }

    setGeofenceStatus({
      checked: true,
      isInside,
      distance: Math.round(nearestDist),
      name: matchedLoc?.name || 'Kantor',
      radius: matchedLoc?.radius || 100,
      effectiveRadius: matchedEffRadius,
    });
  }, [isGeofenceRequired]);

  const syncOfflineData = async () => {
    const rawPending = localStorage.getItem('pending_sync');
    if (!rawPending) return;

    try {
      let pending = [];
      const secret = sessionStorage.getItem('accessToken') || 'fallback-secret';
      try {
        const decryptedStr = await decryptData(rawPending, secret);
        pending = JSON.parse(decryptedStr);
      } catch {
        try {
          pending = JSON.parse(rawPending);
        } catch {
          localStorage.removeItem('pending_sync');
          return;
        }
      }

      if (pending.length === 0) return;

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
              record.photoData,
              { isOfflineSync: true, faceVerificationToken: record.faceVerificationToken }
            );
          } else {
            await attendanceAPI.checkOut(
              record.employeeId,
              record.photoData,
              record.lat,
              record.lng,
              {
                accuracy: record.accuracy,
                timestamp: record.timestamp,
                mode: 'Face ID',
                isOfflineSync: true,
                faceVerificationToken: record.faceVerificationToken
              }
            );
          }
        } catch (err) {
          console.error('Failed to sync offline record:', err);
          remaining.push(record);
        }
      }

      if (remaining.length > 0) {
        const encrypted = await encryptData(JSON.stringify(remaining), secret);
        localStorage.setItem('pending_sync', encrypted);
      } else {
        localStorage.removeItem('pending_sync');
      }
    } catch (err) {
      console.error('Sync offline data error:', err);
    }
  };

  useEffect(() => {
    if (navigator.onLine) syncOfflineData();
    const handleOnline = () => syncOfflineData();
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  // 1. Load face models + config & allowed locations in parallel
  useEffect(() => {
    let cancelled = false;

    loadFaceModels()
      .then(() => {
        if (!cancelled) setModelsReady(true);
      })
      .catch((err) => {
        console.error('Model load failed:', err);
        if (!cancelled) {
          setScanStatus('error');
          setError(t('employee.scanPage.loadModelsFailed', 'Gagal memuat model wajah. Coba muat ulang halaman.'));
        }
      });

    Promise.all([
      authAPI.getMe().catch(() => null),
      settingsAPI.getLocations().catch(() => ({ data: [] }))
    ]).then(([meRes, locRes]) => {
      if (cancelled) return;
      const currentUser = meRes?.user || user;
      if (currentUser?.employee?.id) {
        setResolvedEmpId(currentUser.employee.id);
      }
      if (currentUser?.employee && currentUser.employee.faceStatus && currentUser.employee.faceStatus !== 'ENROLLED') {
        setFaceNotEnrolled(true);
      }
      if (typeof window !== 'undefined' && !window.isSecureContext && window.location.hostname !== 'localhost') {
        setCameraError(t('employee.scanPage.httpsRequired', 'Akses kamera & GPS membutuhkan koneksi HTTPS. Buka sistem melalui domain HTTPS resmi.'));
      }
      const cfg = currentUser?.attendanceConfig || {};
      const resolvedCfg = {
        maxGpsAccuracy: Number(cfg.maxGpsAccuracy) || DEFAULT_MAX_GPS_ACCURACY,
        gpsAccuracyTolerance: cfg.gpsAccuracyTolerance !== undefined ? Number(cfg.gpsAccuracyTolerance) : DEFAULT_GPS_ACCURACY_TOLERANCE,
        strictGeofencing: !!cfg.strictGeofencing,
        geofenceOnCheckOut: cfg.geofenceOnCheckOut !== false,
        livenessDetection: cfg.livenessDetection !== false,
      };
      setAttendanceConfig(resolvedCfg);

      let locs = locRes?.data || [];
      const assignedIds = currentUser?.employee?.locationId
        ? currentUser.employee.locationId.split(',').map(x => x.trim()).filter(Boolean)
        : [];
      if (assignedIds.length > 0) {
        const filtered = locs.filter(loc => assignedIds.includes(String(loc.id)));
        if (filtered.length > 0) locs = filtered;
      }
      setAllowedLocations(locs);
      setConfigReady(true);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // 2. Acquire high-accuracy GPS via multi-sample watchPosition (and allow manual refresh!)
  const startGpsAcquisition = useCallback((cfgOverride, locsOverride) => {
    if (gpsCancelRef.current) {
      gpsCancelRef.current();
      gpsCancelRef.current = null;
    }

    const cfg = cfgOverride || attendanceConfig;
    const locs = locsOverride || allowedLocations;
    const geofenceNeeded = cfg.strictGeofencing && (!isCheckOut || cfg.geofenceOnCheckOut);

    setIsRefreshingGps(true);
    setGpsError(null);
    setGpsSampleInfo(null);
    setStatusText(t('employee.scanPage.lockingGps', 'Mengunci sinyal GPS terbaik...'));

    gpsCancelRef.current = acquireAccurateLocation(
      (position) => {
        const { accuracy, latitude, longitude } = position.coords;
        const nextCoords = { lat: latitude, lng: longitude, accuracy, timestamp: position.timestamp || Date.now() };
        coordsRef.current = nextCoords;
        setGpsAccuracy(Math.round(accuracy));
        setGpsReady(true);
        setIsRefreshingGps(false);
        setGpsError(null);
        evaluateGeofence(nextCoords, locs, cfg);
      },
      (err) => {
        console.warn('GPS error:', err.message);
        setIsRefreshingGps(false);
        if (err.bestPosition?.coords) {
          setGpsAccuracy(Math.round(err.bestPosition.coords.accuracy));
        }
        if (!geofenceNeeded) {
          // Strict geofencing nonaktif atau tidak wajib saat check-out → tetap izinkan scan
          setGpsReady(true);
          setGpsError(null);
        } else {
          setGpsReady(true);
          setGpsError(err.message);
        }
      },
      {
        maxAccuracy: cfg.maxGpsAccuracy || DEFAULT_MAX_GPS_ACCURACY,
        targetAccuracy: 25,
        maxWaitMs: 6000,
        onSample: (info) => {
          setGpsSampleInfo(info);
          setGpsAccuracy(info.bestAccuracy);
        }
      }
    );
  }, [attendanceConfig, allowedLocations, evaluateGeofence, isCheckOut]);

  useEffect(() => {
    if (!configReady) return;
    startGpsAcquisition(attendanceConfig, allowedLocations);
    return () => {
      if (gpsCancelRef.current) {
        gpsCancelRef.current();
        gpsCancelRef.current = null;
      }
    };
  }, [configReady]);

  // 3. When models + config + GPS are ready → activate camera
  useEffect(() => {
    if (modelsReady && configReady && gpsReady && scanStatus === 'loading') {
      setScanStatus('ready');
      setStatusText(t('employee.scanPage.faceCamera', 'Arahkan wajah Anda ke kamera'));
    }
  }, [modelsReady, configReady, gpsReady, scanStatus]);

  // Attendance mutation
  const mutation = useMutation({
    mutationFn: async (faceVerificationToken) => {
      const snap = lastImageSrcRef.current;
      const c = coordsRef.current;

      // Offline Mode Fallback
      if (!navigator.onLine) {
        const rawPending = localStorage.getItem('pending_sync');
        let pending = [];
        const secret = sessionStorage.getItem('accessToken') || 'fallback-secret';
        if (rawPending) {
          try {
            const decryptedStr = await decryptData(rawPending, secret);
            pending = JSON.parse(decryptedStr);
          } catch {
            try { pending = JSON.parse(rawPending); } catch { pending = []; }
          }
        }
        pending.push({
          type: isCheckOut ? 'OUT' : 'IN',
          employeeId: empId,
          mode: 'Face ID',
          lat: c?.lat,
          lng: c?.lng,
          accuracy: c?.accuracy,
          timestamp: c?.timestamp || Date.now(),
          photoData: snap,
          faceVerificationToken
        });
        const encrypted = await encryptData(JSON.stringify(pending), secret);
        localStorage.setItem('pending_sync', encrypted);
        return { message: t('employee.scanPage.savedOffline', 'Offline! Absen disimpan di HP. Segera dapatkan sinyal agar data terkirim otomatis.'), offline: true };
      }

      if (isCheckOut) {
        return attendanceAPI.checkOut(empId, snap, c?.lat, c?.lng, {
          accuracy: c?.accuracy,
          timestamp: c?.timestamp,
          mode: 'Face ID',
          faceVerificationToken,
        });
      }
      return attendanceAPI.checkIn(empId, 'Face ID', c?.lat, c?.lng, c?.accuracy, c?.timestamp, snap, {
        faceVerificationToken,
      });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['today-attendance'] });
      setScanStatus('success');
      setStatusText(data.message || t('common.success', 'Berhasil!'));
      setTimeout(() => navigate('/employee'), 2000);
    },
    onError: (err) => {
      setScanStatus('error');
      setError(err.message || t('employee.scanPage.attendanceFailed', 'Gagal memproses absensi.'));
    },
  });

  // 1:1 Face verification (does NOT touch refreshToken and does NOT leak other employees)
  const doVerify = async (descriptorArray, livenessPassed) => {
    setScanStatus('verifying');
    setStatusText(t('cctvEnroll.verifying', 'Memverifikasi wajah...'));
    try {
      const result = await authAPI.verifySelfFace(descriptorArray, livenessPassed);
      if (result.success && result.faceVerificationToken) {
        setStatusText(t('employee.scanPage.faceVerifiedRecording', 'Wajah terverifikasi! Mencatat kehadiran...'));
        mutation.mutate(result.faceVerificationToken);
      } else {
        setScanStatus('error');
        setError(result.message || t('employee.scanPage.faceMismatch', 'Wajah tidak cocok dengan akun Anda.'));
      }
    } catch (err) {
      console.error('Verify self face error:', err);
      setScanStatus('error');
      setError(err.message || t('employee.scanPage.verifyFailed', 'Gagal memverifikasi wajah.'));
    }
  };

  // Capture & extract 128-dim descriptor
  const capture = useCallback(async (livenessPassed = false) => {
    if (!webcamRef.current || !areModelsLoaded()) return;

    const imageSrc = webcamRef.current.getScreenshot();
    if (!imageSrc) return;
    lastImageSrcRef.current = imageSrc;

    setScanStatus('detecting');
    setStatusText(t('employee.scanPage.analyzingFace', 'Menganalisis wajah...'));
    setError(null);

    try {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.src = imageSrc;
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Gagal memuat gambar kamera'));
      });

      const detection = await faceapi
        .detectSingleFace(img, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.35 }))
        .withFaceLandmarks()
        .withFaceDescriptor();

      if (detection) {
        doVerify(Array.from(detection.descriptor), livenessPassed);
      } else {
        setScanStatus('error');
        setError(t('employee.scanPage.faceNotClear', 'Wajah tidak terdeteksi dengan jelas. Pastikan pencahayaan cukup dan wajah di tengah lingkaran.'));
      }
    } catch (err) {
      console.error('Capture error:', err);
      setScanStatus('error');
      setError(err.message || t('employee.scanPage.scanFailed', 'Gagal memindai wajah.'));
    }
  }, [empId]);

  // Real-time face guide + Quality Gate + Active Blink Liveness (EAR) langsung pada elemen <video>
  // (3-5x lebih cepat & akurat menangkap kedipan alami dibanding getScreenshot + new Image per tick)
  useEffect(() => {
    if (scanStatus !== 'ready' || !modelsReady || isGeofenceBlocked || isGpsBlocked || isRefreshingGps || faceNotEnrolled || !!cameraError) {
      if (faceGuideRef.current) clearTimeout(faceGuideRef.current);
      faceGuideRef.current = null;
      return;
    }

    autoCaptureTriggeredRef.current = false;
    stableCountRef.current = 0;
    boxHistoryRef.current = [];
    blinkDetectedRef.current = false;
    wasEyesOpenRef.current = false;
    eyesClosedSeenRef.current = false;
    earBaselineSamplesRef.current = [];
    earBaselineRef.current = 0.29;
    scanStartTimeRef.current = Date.now();
    setBlinkStatus('waiting');
    let stopped = false;

    const runLoop = async () => {
      if (stopped || autoCaptureTriggeredRef.current) return;
      try {
        const video = webcamRef.current?.video;
        if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
          faceGuideRef.current = setTimeout(runLoop, 150);
          return;
        }

        const detection = await faceapi
          .detectSingleFace(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.3 }))
          .withFaceLandmarks();

        if (stopped || autoCaptureTriggeredRef.current) return;

        if (!detection) {
          setFaceGuideStatus('not-detected');
          stableCountRef.current = 0;
          boxHistoryRef.current = [];
          faceGuideRef.current = setTimeout(runLoop, 90);
          return;
        }

        const box = detection.detection.box;
        const score = detection.detection.score;
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const relW = vw > 0 ? box.width / vw : 0;
        const cx = vw > 0 ? (box.x + box.width / 2) / vw : 0.5;
        const cy = vh > 0 ? (box.y + box.height / 2) / vh : 0.5;

        // Quality Gate F6: skor cukup, ukuran wajah tidak terlalu jauh, dan posisi di dalam oval
        if (score < 0.45 || relW < 0.18) {
          setFaceGuideStatus('too-far');
          stableCountRef.current = 0;
          faceGuideRef.current = setTimeout(runLoop, 90);
          return;
        }
        if (cx < 0.18 || cx > 0.82 || cy < 0.10 || cy > 0.90) {
          setFaceGuideStatus('off-center');
          stableCountRef.current = 0;
          faceGuideRef.current = setTimeout(runLoop, 90);
          return;
        }

        setFaceGuideStatus('detected');

        // Timeout berbasis waktu (30 detik) untuk mencegah foto statis menunggu tanpa batas
        if (Date.now() - scanStartTimeRef.current > 30000) {
          setScanStatus('error');
          setError(
            livenessRequired
              ? 'Verifikasi kedipan mata habis waktu (30 detik). Pastikan pencahayaan cukup lalu kedipkan mata 1x dengan jelas.'
              : t('employee.scanPage.scanTimeout', 'Waktu pemindaian wajah habis. Silakan coba lagi.')
          );
          return;
        }

        if (livenessRequired) {
          // Active Blink Liveness via Eye Aspect Ratio (EAR)
          const leftEye = detection.landmarks.getLeftEye();
          const rightEye = detection.landmarks.getRightEye();
          const ear = (calcEyeAspectRatio(leftEye) + calcEyeAspectRatio(rightEye)) / 2;

          // Bangun baseline mata terbuka dari 3 frame awal yang wajar
          if (earBaselineSamplesRef.current.length < 3 && ear >= 0.21) {
            earBaselineSamplesRef.current.push(ear);
            const avg = earBaselineSamplesRef.current.reduce((a, b) => a + b, 0) / earBaselineSamplesRef.current.length;
            earBaselineRef.current = Math.max(0.24, Math.min(0.38, avg));
          }

          const baseline = earBaselineRef.current;
          const closeThreshold = Math.min(baseline * 0.82, 0.245);
          const openThreshold = Math.min(baseline * 0.89, 0.26);

          if (!wasEyesOpenRef.current) {
            if (ear >= openThreshold) {
              wasEyesOpenRef.current = true;
            }
          } else if (!eyesClosedSeenRef.current) {
            if (ear < closeThreshold) {
              eyesClosedSeenRef.current = true;
              setBlinkStatus('eyes-closed');
            }
          } else if (!blinkDetectedRef.current) {
            if (ear >= openThreshold) {
              blinkDetectedRef.current = true;
              setBlinkStatus('detected');
              autoCaptureTriggeredRef.current = true;
              capture(true);
              return;
            }
          }
        } else {
          // Passive mode (bila liveness dimatikan admin di Settings)
          boxHistoryRef.current.push({ x: box.x, y: box.y, w: box.width, h: box.height });
          if (boxHistoryRef.current.length > 5) boxHistoryRef.current.shift();
          stableCountRef.current++;

          if (stableCountRef.current >= 4 && !autoCaptureTriggeredRef.current) {
            autoCaptureTriggeredRef.current = true;
            capture(false);
            return;
          }
        }
      } catch (err) {
        console.error('Guide check error:', err);
      }

      if (!stopped && !autoCaptureTriggeredRef.current) {
        faceGuideRef.current = setTimeout(runLoop, 70);
      }
    };

    faceGuideRef.current = setTimeout(runLoop, 150);

    return () => {
      stopped = true;
      if (faceGuideRef.current) clearTimeout(faceGuideRef.current);
      faceGuideRef.current = null;
    };
  }, [scanStatus, modelsReady, capture, isGeofenceBlocked, isGpsBlocked, isRefreshingGps, livenessRequired, faceNotEnrolled, cameraError]);

  const resetScan = () => {
    setScanStatus('ready');
    setError(null);
    setStatusText(t('employee.scanPage.faceCamera', 'Arahkan wajah Anda ke kamera'));
    setFaceGuideStatus('none');
    stableCountRef.current = 0;
    autoCaptureTriggeredRef.current = false;
    blinkDetectedRef.current = false;
    wasEyesOpenRef.current = false;
    eyesClosedSeenRef.current = false;
    earBaselineSamplesRef.current = [];
    earBaselineRef.current = 0.29;
    scanStartTimeRef.current = Date.now();
    setBlinkStatus('waiting');
  };

  const getBorderColor = () => {
    if (scanStatus === 'success') return 'border-emerald-400 shadow-[0_0_30px_rgba(16,185,129,0.4)]';
    if (scanStatus === 'error') return 'border-red-400 shadow-[0_0_30px_rgba(239,68,68,0.4)]';
    if (scanStatus === 'detecting' || scanStatus === 'verifying' || blinkStatus === 'detected') {
      return 'border-emerald-400 shadow-[0_0_25px_rgba(16,185,129,0.4)]';
    }
    if (faceGuideStatus === 'detected') return 'border-blue-400 shadow-[0_0_20px_rgba(96,165,250,0.35)]';
    return 'border-white/25';
  };

  const cameraActive = (scanStatus === 'ready' || scanStatus === 'detecting' || scanStatus === 'verifying') && !isGeofenceBlocked && !isGpsBlocked && !faceNotEnrolled && !cameraError;
  const gpsBadge = getGpsQualityBadge(gpsAccuracy);

  return (
    <div className="fixed inset-0 flex flex-col font-sans bg-slate-900">
      {/* Header */}
      <div className="relative z-20 px-4 pt-4 pb-2 flex items-center justify-between bg-gradient-to-b from-black/60 to-transparent">
        <button
          onClick={() => navigate('/employee')}
          className="w-9 h-9 flex items-center justify-center bg-card/10 backdrop-blur-sm border border-white/20 hover:bg-card/20 rounded-xl transition-all"
        >
          <ChevronLeft className="w-5 h-5 text-white" />
        </button>

        <div className="flex flex-col items-center">
          <span className="text-[9px] font-semibold uppercase tracking-wider text-blue-400 mb-0.5">
            {t('employee.scanPage.biometricScan', 'PEMINDAIAN BIOMETRIK')}
          </span>
          <span className="font-bold text-sm text-white tracking-tight">
            {isCheckOut ? t('employee.scanPage.titleCheckOut', 'Absen Pulang') : t('employee.scanPage.titleCheckIn', 'Absen Masuk')}
          </span>
        </div>

        <button
          type="button"
          onClick={() => startGpsAcquisition()}
          disabled={isRefreshingGps}
          title={t('employee.scanPage.refreshGps', 'Perbarui Lokasi GPS')}
          className="h-9 px-2.5 flex items-center justify-center gap-1.5 bg-card/10 backdrop-blur-sm border border-white/20 hover:bg-card/20 rounded-xl text-white text-[10px] font-bold transition-all disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingGps ? 'animate-spin text-blue-400' : 'text-emerald-400'}`} />
          <span className="hidden sm:inline">GPS</span>
        </button>
      </div>

      {/* Camera Area */}
      <div className="flex-1 relative">
        {cameraActive && (
          <Webcam
            audio={false}
            ref={webcamRef}
            mirrored={true}
            screenshotFormat="image/jpeg"
            screenshotQuality={0.75}
            videoConstraints={{ facingMode: 'user', width: 640, height: 480, frameRate: 30 }}
            onUserMediaError={(err) => {
              console.error('Camera access error:', err);
              const msg = err?.name === 'NotAllowedError'
                ? 'Izin kamera ditolak. Aktifkan izin Kamera untuk browser di pengaturan HP Anda, lalu muat ulang.'
                : err?.name === 'NotFoundError'
                ? 'Kamera tidak ditemukan pada perangkat ini.'
                : 'Gagal membuka kamera. Pastikan kamera tidak sedang dipakai aplikasi lain dan buka lewat HTTPS.';
              setCameraError(msg);
            }}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}

        {/* Face Not Enrolled Blocker */}
        {faceNotEnrolled && (
          <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center p-6 text-center space-y-4 z-40">
            <div className="w-16 h-16 bg-rose-500/15 rounded-full flex items-center justify-center border border-rose-500/30 text-rose-400">
              <ScanFace className="w-8 h-8" />
            </div>
            <h3 className="text-white font-bold text-lg">{t('employee.scanPage.faceNotRegistered', 'Wajah Belum Terdaftar')}</h3>
            <p className="text-white/70 text-sm max-w-xs leading-relaxed">
              {t('employee.scanPage.faceNotRegisteredDesc', 'Data wajah Anda belum terdaftar di sistem. Silakan daftarkan wajah terlebih dahulu melalui menu Profil atau hubungi HRD.')}
            </p>
            <div className="flex flex-col gap-2.5 w-full max-w-xs pt-2">
              <button
                type="button"
                onClick={() => navigate('/employee/profile')}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl text-sm font-bold transition-colors"
              >
                {t('employee.scanPage.openProfile', 'Buka Profil Saya')}
              </button>
              <button
                type="button"
                onClick={() => navigate('/employee')}
                className="w-full bg-card/10 hover:bg-card/20 text-white px-6 py-3 rounded-xl text-sm font-semibold border border-white/10 transition-colors"
              >
                {t('employee.scanPage.backHome', 'Kembali ke Beranda')}
              </button>
            </div>
          </div>
        )}

        {/* Camera Permission / HTTPS Error Screen */}
        {!faceNotEnrolled && cameraError && (
          <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center p-6 text-center space-y-4 z-40">
            <div className="w-16 h-16 bg-amber-500/15 rounded-full flex items-center justify-center border border-amber-500/30 text-amber-400">
              <XCircle className="w-8 h-8" />
            </div>
            <h3 className="text-white font-bold text-lg">{t('employee.scanPage.cameraUnavailable', 'Kamera Tidak Dapat Diakses')}</h3>
            <p className="text-white/70 text-sm max-w-xs leading-relaxed">{cameraError}</p>
            <button
              type="button"
              onClick={() => {
                setCameraError(null);
                resetScan();
              }}
              className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl text-sm font-bold transition-colors"
            >
              {t('employee.scanPage.retryCamera', 'Coba Buka Kamera Lagi')}
            </button>
          </div>
        )}

        {/* GPS Error / Akurasi Rendah Screen (dengan tombol Perbarui GPS) */}
        {isGpsBlocked && (
          <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center p-6 text-center space-y-4 z-30">
            <div className="w-16 h-16 bg-amber-500/15 rounded-full flex items-center justify-center border border-amber-500/30 text-amber-400">
              <MapPin className="w-8 h-8" />
            </div>
            <h3 className="text-white font-bold text-lg">{t('employee.scanPage.gpsNotAccurate', 'Sinyal GPS Belum Akurat')}</h3>
            <p className="text-white/70 text-sm max-w-xs leading-relaxed">{gpsError}</p>
            {gpsAccuracy !== null && (
              <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-bold ${gpsBadge.cls}`}>
                <span className={`w-2 h-2 rounded-full ${gpsBadge.dot}`} />
                <span>Akurasi saat ini: ±{gpsAccuracy}m (Batas maks: {attendanceConfig.maxGpsAccuracy}m)</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => startGpsAcquisition()}
              disabled={isRefreshingGps}
              className="mt-2 inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl text-sm font-bold shadow-lg transition-all active:scale-95 disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshingGps ? 'animate-spin' : ''}`} />
              {isRefreshingGps ? t('employee.scanPage.searchingGps', 'Mencari Sinyal GPS...') : t('employee.scanPage.refreshGps', 'Perbarui Lokasi GPS')}
            </button>
          </div>
        )}

        {/* Out of Radius Screen (dengan info akurasi & tombol Perbarui GPS) */}
        {!isGpsBlocked && isGeofenceBlocked && (
          <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center p-6 text-center space-y-4 z-30">
            <div className="w-16 h-16 bg-rose-500/10 rounded-full flex items-center justify-center border border-rose-500/20 text-rose-500">
              <XCircle className="w-8 h-8" />
            </div>
            <h3 className="text-white font-bold text-lg">{t('employee.scanPage.outOfRadius', 'Di Luar Area Kantor')}</h3>
            <p className="text-white/70 text-sm max-w-xs leading-relaxed">
              Jarak Anda saat ini <strong className="text-white">{geofenceStatus.distance}m</strong> dari{' '}
              <strong className="text-white">{geofenceStatus.name}</strong> (batas radius efektif{' '}
              <strong className="text-white">{geofenceStatus.effectiveRadius}m</strong>).
            </p>
            {gpsAccuracy !== null && (
              <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border text-xs font-bold ${gpsBadge.cls}`}>
                <MapPin className="w-3.5 h-3.5" />
                <span>Akurasi GPS: ±{gpsAccuracy}m</span>
              </div>
            )}
            <p className="text-white/50 text-xs max-w-xs">
              Jika Anda sudah berada di dalam area pabrik, tekan tombol di bawah untuk mengunci ulang satelit GPS.
            </p>
            <button
              type="button"
              onClick={() => startGpsAcquisition()}
              disabled={isRefreshingGps}
              className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl text-sm font-bold shadow-lg transition-all active:scale-95 disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshingGps ? 'animate-spin' : ''}`} />
              {isRefreshingGps ? t('employee.scanPage.relockingGps', 'Mengunci Ulang GPS...') : t('employee.scanPage.refreshGps', 'Perbarui Lokasi GPS')}
            </button>
          </div>
        )}

        {/* Loading state */}
        {(scanStatus === 'loading' || (isRefreshingGps && !cameraActive && !isGpsBlocked && !isGeofenceBlocked)) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900 z-20 px-6 text-center">
            <div className="w-20 h-20 bg-slate-800 rounded-full flex items-center justify-center mb-5 border border-slate-700">
              <ScanFace className="w-10 h-10 text-blue-400" />
            </div>
            <Loader2 className="w-8 h-8 text-blue-400 animate-spin mb-3" />
            <p className="text-white/80 text-sm font-medium">{statusText}</p>
            {gpsSampleInfo && (
              <p className="text-blue-300/80 text-xs mt-2 font-mono">
                Sampel #{gpsSampleInfo.sampleCount} · Akurasi terbaik ±{gpsSampleInfo.bestAccuracy}m
              </p>
            )}
          </div>
        )}

        {/* Elliptical Face Cutout */}
        {cameraActive && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: 'radial-gradient(ellipse 42% 32% at 50% 42%, transparent 68%, rgba(0,0,0,0.72) 100%)'
            }}
          />
        )}

        {/* Face Target Oval */}
        {cameraActive && (
          <div
            className={`absolute top-[42%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[72vw] h-[50vh] max-w-[380px] max-h-[520px] border-[3px] rounded-[50%] transition-all duration-300 pointer-events-none ${getBorderColor()}`}
          />
        )}

        {/* Liveness Prompt Pill on Camera */}
        {cameraActive && scanStatus === 'ready' && livenessRequired && faceGuideStatus === 'detected' && (
          <div className="absolute top-6 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
            <div className={`flex items-center gap-2 px-4 py-2 rounded-full backdrop-blur-md border text-xs font-bold shadow-lg ${
              blinkStatus === 'detected'
                ? 'bg-emerald-500/30 border-emerald-400/60 text-emerald-200'
                : 'bg-blue-600/40 border-blue-400/60 text-white animate-pulse'
            }`}>
              <Eye className="w-4 h-4" />
              <span>{blinkStatus === 'detected' ? 'Kedipan Terdeteksi!' : 'Kedipkan Mata 1x'}</span>
            </div>
          </div>
        )}

        {/* Success Overlay */}
        {scanStatus === 'success' && (
          <div className="absolute inset-0 bg-slate-900/85 backdrop-blur-sm flex flex-col items-center justify-center z-20 px-6 text-center">
            <CheckCircle2 className="w-20 h-20 text-emerald-400 mb-4" />
            <p className="text-emerald-400 font-bold text-xl mb-1">{t('employee.scanPage.verified', 'Terverifikasi')}</p>
            <p className="text-white/70 text-sm">{statusText}</p>
          </div>
        )}

        {/* Error Overlay */}
        {scanStatus === 'error' && (
          <div className="absolute inset-0 bg-slate-900/92 backdrop-blur-sm flex flex-col items-center justify-center z-20 px-8">
            <div className="w-16 h-16 bg-red-500/20 rounded-full flex items-center justify-center mb-4 border border-red-400/30">
              <XCircle className="w-8 h-8 text-red-400" />
            </div>
            <p className="text-white font-bold text-lg mb-2 text-center">{t('employee.scanPage.failed', 'Gagal')}</p>
            <p className="text-white/70 text-sm text-center mb-6 leading-relaxed">{error}</p>
            <div className="flex flex-col items-center gap-3 w-full max-w-xs">
              {error && /koreksi|check-?in/i.test(error) && (
                <button
                  onClick={() => navigate('/employee/correction')}
                  className="w-full bg-amber-500 hover:bg-amber-600 text-white px-6 py-3 rounded-xl text-sm font-bold transition-colors"
                >
                  {t('employee.scanPage.applyCorrection', 'Ajukan Koreksi')}
                </button>
              )}
              {error && /gps|radius|lokasi|akurasi/i.test(error) && (
                <button
                  onClick={() => {
                    resetScan();
                    startGpsAcquisition();
                  }}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  Perbarui GPS &amp; Coba Lagi
                </button>
              )}
              <button
                onClick={resetScan}
                className="w-full bg-card/10 hover:bg-card/20 text-white px-6 py-3 rounded-xl text-sm font-semibold transition-colors border border-white/10"
              >
                {t('employee.scanPage.tryAgain', 'Coba Lagi')}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Status Bar */}
      <div className="relative z-20 px-5 py-4 bg-gradient-to-t from-black/85 to-transparent space-y-3">
        {/* Geofence & GPS Accuracy Status Badges */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {geofenceStatus.checked && (
            <div className={`flex items-center gap-1.5 py-1 px-3 rounded-full border backdrop-blur-md text-[10px] font-bold uppercase tracking-wider ${
              geofenceStatus.isInside
                ? 'bg-emerald-500/20 border-emerald-500/35 text-emerald-300'
                : 'bg-rose-500/20 border-rose-500/35 text-rose-300'
            }`}>
              <span className={`w-1.5 h-1.5 rounded-full ${geofenceStatus.isInside ? 'bg-emerald-400' : 'bg-rose-400 animate-ping'}`} />
              <span>
                {geofenceStatus.isInside
                  ? `${geofenceStatus.name} (${geofenceStatus.distance}m)`
                  : `Luar Area: ${geofenceStatus.distance}m / ${geofenceStatus.effectiveRadius}m`}
              </span>
            </div>
          )}

          {gpsAccuracy !== null && (
            <div className={`flex items-center gap-1.5 py-1 px-3 rounded-full border backdrop-blur-md text-[10px] font-bold tracking-wider ${gpsBadge.cls}`}>
              <MapPin className="w-3 h-3" />
              <span>{gpsBadge.label}</span>
            </div>
          )}
        </div>

        {/* Face Guide / Processing Status */}
        {scanStatus === 'ready' && !isGeofenceBlocked && !isGpsBlocked && (
          <div className="flex items-center justify-center gap-2">
            <span className={`w-2 h-2 rounded-full ${faceGuideStatus === 'detected' ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            <span className="text-white/90 text-xs font-semibold">{getGuideMessage()}</span>
          </div>
        )}

        {(scanStatus === 'detecting' || scanStatus === 'verifying') && (
          <div className="flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />
            <span className="text-white/85 text-xs font-medium">{statusText}</span>
          </div>
        )}

        <button
          onClick={() => navigate('/employee')}
          className="w-full bg-card/10 hover:bg-card/15 backdrop-blur-sm text-white/80 py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 border border-white/10 active:scale-[0.98] transition-all"
        >
          <ChevronLeft className="w-4 h-4" />
          {t('employee.scanPage.back', 'Kembali')}
        </button>
      </div>
    </div>
  );
};

export default Scan;
