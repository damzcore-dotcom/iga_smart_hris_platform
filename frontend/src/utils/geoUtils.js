/**
 * High-Accuracy GPS Acquisition & Geofence Helper
 *
 * Menggunakan watchPosition multi-sample warm-up (maks 6 detik) agar GPS cold-start
 * (yang awalnya mengunci BTS/WiFi 200-800m) sempat berpindah ke satelit/Fused GPS terbaik
 * sebelum mengunci koordinat absensi.
 */

import i18n from '../i18n';

export const DEFAULT_MAX_GPS_ACCURACY = 100;      // meter (selaras dengan backend)
export const DEFAULT_GPS_ACCURACY_TOLERANCE = 50; // meter (selaras dengan backend)
export const ACCURACY_TOLERANCE_FACTOR = 0.6;     // 60% akurasi, dibatasi toleranceCap

/**
 * Hitung jarak Haversine (meter) antara 2 koordinat.
 */
export const getDistanceMeters = (lat1, lon1, lat2, lon2) => {
  const R = 6371000;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) *
    Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
};

/**
 * Rumus radius efektif identik dengan backend/src/utils/geofence.js:
 *   effectiveRadius = baseRadius + min(accuracy * 0.6, accuracyTolerance)
 */
export const computeEffectiveRadius = (
  baseRadius,
  accuracy = 0,
  accuracyTolerance = DEFAULT_GPS_ACCURACY_TOLERANCE
) => {
  const r = Number.isFinite(Number(baseRadius)) ? Number(baseRadius) : 100;
  const acc = Number.isFinite(Number(accuracy)) && Number(accuracy) > 0 ? Number(accuracy) : 0;
  const cap = Number.isFinite(Number(accuracyTolerance)) && Number(accuracyTolerance) >= 0
    ? Number(accuracyTolerance)
    : DEFAULT_GPS_ACCURACY_TOLERANCE;
  const appliedTolerance = Math.min(acc * ACCURACY_TOLERANCE_FACTOR, cap);
  return {
    effectiveRadius: r + appliedTolerance,
    appliedTolerance: Math.round(appliedTolerance),
  };
};

/**
 * Ambil lokasi GPS terbaik menggunakan watchPosition multi-sample warm-up.
 * Mengembalikan fungsi cancel() untuk membersihkan watcher saat unmount / refresh ulang.
 *
 * @param {(pos: GeolocationPosition) => void} onSuccess
 * @param {(err: Error & { code?: string, bestPosition?: GeolocationPosition }) => void} onError
 * @param {{ maxAccuracy?: number, targetAccuracy?: number, maxWaitMs?: number, onSample?: (info: object) => void }} opts
 * @returns {() => void} cancel function
 */
export const acquireAccurateLocation = (onSuccess, onError, opts = {}) => {
  if (!navigator.geolocation) {
    const err = new Error(i18n.t('geo.unsupported', 'Browser Anda tidak mendukung layanan lokasi (GPS).'));
    err.code = 'GPS_UNSUPPORTED';
    onError(err);
    return () => {};
  }

  const maxAccuracy = Number.isFinite(Number(opts.maxAccuracy)) && Number(opts.maxAccuracy) > 0
    ? Number(opts.maxAccuracy)
    : DEFAULT_MAX_GPS_ACCURACY;
  const targetAccuracy = Number.isFinite(Number(opts.targetAccuracy)) ? Number(opts.targetAccuracy) : 25;
  const maxWaitMs = Number.isFinite(Number(opts.maxWaitMs)) ? Number(opts.maxWaitMs) : 6000;
  const onSample = typeof opts.onSample === 'function' ? opts.onSample : null;

  let finished = false;
  let watchId = null;
  let timerId = null;
  let bestPos = null;
  let goodSamples = [];
  let lastValidSample = null;
  let impossibleJumpCount = 0;
  let sampleCount = 0;
  const startTime = Date.now();

  const cleanup = () => {
    if (watchId !== null) {
      try { navigator.geolocation.clearWatch(watchId); } catch {}
      watchId = null;
    }
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const finalize = () => {
    if (finished) return;
    finished = true;
    cleanup();

    if (!bestPos) {
      const err = new Error(i18n.t('geo.lockFailed', 'Gagal mengunci sinyal GPS. Pastikan GPS/Lokasi aktif dan coba lagi di area lebih terbuka.'));
      err.code = 'GPS_TIMEOUT';
      onError(err);
      return;
    }

    const bestAcc = bestPos.coords.accuracy;
    if (!Number.isFinite(bestAcc) || bestAcc <= 0) {
      const err = new Error(i18n.t('geo.invalidAccuracy', 'Nilai akurasi GPS tidak valid (terindikasi lokasi palsu). Matikan aplikasi Fake GPS.'));
      err.code = 'GPS_MOCK_SUSPECT';
      onError(err);
      return;
    }

    if (impossibleJumpCount >= 2) {
      const err = new Error(i18n.t('geo.mockJump', 'Terdeteksi loncatan koordinat GPS tidak wajar. Pastikan aplikasi Fake GPS / Mock Location dimatikan.'));
      err.code = 'GPS_MOCK_SUSPECT';
      onError(err);
      return;
    }

    if (bestAcc > maxAccuracy) {
      const err = new Error(
        i18n.t('geo.accuracyTooLow', { acc: Math.round(bestAcc), max: maxAccuracy, defaultValue: `Akurasi GPS masih terlalu rendah (±${Math.round(bestAcc)}m, batas maks ${maxAccuracy}m). Pindah ke area terbuka atau dekat jendela lalu tekan "Perbarui GPS".` })
      );
      err.code = 'GPS_ACCURACY_TOO_LOW';
      err.bestPosition = bestPos;
      err.accuracy = Math.round(bestAcc);
      onError(err);
      return;
    }

    onSuccess(bestPos);
  };

  // Batas waktu warm-up: setelah maxWaitMs, pilih sampel terbaik yang terkumpul
  timerId = setTimeout(finalize, maxWaitMs);

  const geoOptions = { enableHighAccuracy: true, timeout: Math.max(maxWaitMs + 4000, 10000), maximumAge: 0 };

  watchId = navigator.geolocation.watchPosition(
    (pos) => {
      if (finished) return;
      const { latitude, longitude, accuracy } = pos.coords;

      // Abaikan koordinat rusak / Null Island
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || (latitude === 0 && longitude === 0)) {
        return;
      }

      sampleCount++;

      // Deteksi loncatan koordinat tidak wajar antar sampel (anti-Fake-GPS berbasis kecepatan, bukan angka bulat!)
      if (lastValidSample) {
        const dtSec = Math.max(0.2, (pos.timestamp - lastValidSample.timestamp) / 1000);
        const jumpDist = getDistanceMeters(
          lastValidSample.coords.latitude,
          lastValidSample.coords.longitude,
          latitude,
          longitude
        );
        const speedKmh = (jumpDist / 1000) / (dtSec / 3600);
        // Jika berpindah > 500m dengan kecepatan > 300 km/jam dalam hitungan detik, abaikan sampel anomali
        // (kecuali akurasi sebelumnya memang buruk > 200m dan sekarang baru pindah dari BTS ke satelit)
        if (jumpDist > 500 && speedKmh > 300 && lastValidSample.coords.accuracy <= 100 && accuracy <= 100) {
          impossibleJumpCount++;
          return;
        }
      }

      lastValidSample = pos;

      // Simpan best-fix (akurasi terkecil; jika seri, pilih yang terbaru)
      if (!bestPos || (Number.isFinite(accuracy) && accuracy > 0 && accuracy <= bestPos.coords.accuracy)) {
        bestPos = pos;
      }

      if (onSample) {
        onSample({
          lat: latitude,
          lng: longitude,
          accuracy: Math.round(accuracy),
          bestAccuracy: Math.round(bestPos.coords.accuracy),
          sampleCount,
          elapsedMs: Date.now() - startTime,
        });
      }

      // Fast-path: jika sudah dapat sampel sangat akurat (<= targetAccuracy), tidak perlu menunggu 6 detik penuh
      if (Number.isFinite(accuracy) && accuracy > 0 && accuracy <= targetAccuracy) {
        goodSamples.push(pos);
        // 1 sampel super akurat (<= 15m) setelah >= 600ms, atau 2 sampel akurat (<= 25m) yang konsisten
        if (
          (accuracy <= 15 && Date.now() - startTime >= 600) ||
          goodSamples.length >= 2
        ) {
          finalize();
        }
      }
    },
    (err) => {
      if (finished) return;
      // Jika sudah ada sampel yang layak sebelum error timeout, gunakan sampel terbaik
      if (bestPos && err.code === 3) {
        finalize();
        return;
      }
      finished = true;
      cleanup();

      let msg = i18n.t('geo.enableGps', 'Harap aktifkan layanan lokasi (GPS) untuk melakukan absensi.');
      let code = 'GPS_ERROR';
      if (err.code === 1) {
        msg = i18n.t('geo.permissionDenied', 'Izin lokasi ditolak. Aktifkan izin Lokasi untuk browser di pengaturan HP Anda.');
        code = 'GPS_PERMISSION_DENIED';
      } else if (err.code === 2) {
        msg = i18n.t('geo.unavailable', 'Lokasi GPS tidak tersedia. Pastikan GPS/Lokasi HP menyala.');
        code = 'GPS_UNAVAILABLE';
      } else if (err.code === 3) {
        msg = i18n.t('geo.timeout', 'Waktu pencarian GPS habis. Coba pindah ke area lebih terbuka lalu tekan "Perbarui GPS".');
        code = 'GPS_TIMEOUT';
      }
      const errorObj = new Error(msg);
      errorObj.code = code;
      onError(errorObj);
    },
    geoOptions
  );

  return () => {
    finished = true;
    cleanup();
  };
};

// Alias kompatibilitas mundur
export const verifyRealLocation = acquireAccurateLocation;
