/**
 * Geofence Utility (Single Source of Truth — Frontend & Backend aligned)
 * Uses Haversine formula + accuracy-weighted tolerance + anti-spoof travel check
 */

const DEFAULT_MAX_GPS_ACCURACY = 100;       // Batas maksimal akurasi GPS (meter)
const DEFAULT_GPS_ACCURACY_TOLERANCE = 50;  // Toleransi tambahan maksimal untuk sinyal indoor (meter)
const ACCURACY_TOLERANCE_FACTOR = 0.6;      // Proporsi akurasi yang dijadikan toleransi (60%)
const DEFAULT_MAX_GPS_AGE_MS = 3 * 60 * 1000;        // 3 menit untuk absen online real-time
const DEFAULT_MAX_OFFLINE_AGE_MS = 24 * 60 * 60 * 1000; // 24 jam untuk antrean offline sync

/**
 * Calculate distance between two coordinates using Haversine formula
 * @param {number} lat1 - User latitude
 * @param {number} lng1 - User longitude
 * @param {number} lat2 - Office latitude
 * @param {number} lng2 - Office longitude
 * @returns {number} Distance in meters
 */
function haversineDistance(lat1, lng1, lat2, lng2) {
  const R = 6371000; // Earth's radius in meters
  const toRad = (deg) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Check if user is within geofence radius
 * @param {number} userLat
 * @param {number} userLng
 * @param {number} officeLat
 * @param {number} officeLng
 * @param {number} radiusMeters
 * @returns {{ isWithin: boolean, distance: number }}
 */
function isWithinGeofence(userLat, userLng, officeLat, officeLng, radiusMeters) {
  const distance = haversineDistance(userLat, userLng, officeLat, officeLng);
  return {
    isWithin: distance <= radiusMeters,
    distance: Math.round(distance),
  };
}

/**
 * Hitung radius efektif dengan toleransi proporsional terhadap akurasi GPS indoor.
 * Rumus identik di frontend (Scan.jsx) dan backend (attendanceController.js):
 *   effectiveRadius = baseRadius + min(accuracy * 0.6, accuracyTolerance)
 */
function computeEffectiveRadius(baseRadius, accuracy, accuracyTolerance = DEFAULT_GPS_ACCURACY_TOLERANCE) {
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
}

/**
 * Validasi menyeluruh koordinat GPS & geofence terhadap daftar lokasi kantor.
 */
function validateGeofence({
  lat,
  lng,
  accuracy,
  timestamp,
  isOfflineSync = false,
  locations = [],
  maxAccuracy = DEFAULT_MAX_GPS_ACCURACY,
  accuracyTolerance = DEFAULT_GPS_ACCURACY_TOLERANCE,
  maxAgeMs = DEFAULT_MAX_GPS_AGE_MS,
}) {
  const numLat = lat === null || lat === undefined || lat === '' ? NaN : Number(lat);
  const numLng = lng === null || lng === undefined || lng === '' ? NaN : Number(lng);

  // Aman untuk garis khatulistiwa (lat = 0), tetapi tolak NaN, out-of-range, dan Null Island (0, 0)
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) {
    return { valid: false, status: 400, code: 'GPS_MISSING', reason: 'Lokasi GPS wajib aktif untuk melakukan absensi.' };
  }
  if (numLat < -90 || numLat > 90 || numLng < -180 || numLng > 180 || (numLat === 0 && numLng === 0)) {
    return { valid: false, status: 400, code: 'GPS_INVALID', reason: 'Koordinat GPS tidak valid. Silakan perbarui lokasi GPS Anda.' };
  }

  // 1. Validasi Akurasi GPS
  const hasAccuracy = accuracy !== null && accuracy !== undefined && accuracy !== '';
  const numAcc = hasAccuracy ? Number(accuracy) : null;
  const effectiveMaxAcc = Number.isFinite(Number(maxAccuracy)) && Number(maxAccuracy) > 0
    ? Number(maxAccuracy)
    : DEFAULT_MAX_GPS_ACCURACY;

  if (numAcc !== null) {
    if (!Number.isFinite(numAcc) || numAcc <= 0) {
      return { valid: false, status: 403, code: 'GPS_ACCURACY_INVALID', reason: 'Nilai akurasi GPS tidak valid (terindikasi lokasi palsu).' };
    }
    if (numAcc > effectiveMaxAcc) {
      return {
        valid: false,
        status: 403,
        code: 'GPS_ACCURACY_TOO_LOW',
        accuracy: Math.round(numAcc),
        maxAccuracy: effectiveMaxAcc,
        reason: `Akurasi GPS terlalu rendah (±${Math.round(numAcc)}m, batas maks ${effectiveMaxAcc}m). Pindah ke area terbuka lalu tekan "Perbarui GPS".`,
      };
    }
  }

  // 2. Validasi Kesegaran (Freshness) Timestamp GPS
  let flag = null;
  if (timestamp !== null && timestamp !== undefined && timestamp !== '') {
    const numTs = Number(timestamp);
    if (Number.isFinite(numTs) && numTs > 0) {
      const age = Date.now() - numTs;
      if (isOfflineSync) {
        if (age > DEFAULT_MAX_OFFLINE_AGE_MS || age < -5 * 60 * 1000) {
          return { valid: false, status: 403, code: 'GPS_OFFLINE_EXPIRED', reason: 'Data lokasi offline terlalu lama (> 24 jam) atau waktu perangkat tidak sesuai.' };
        }
        flag = 'OFFLINE_SYNC';
      } else {
        if (age > maxAgeMs) {
          return { valid: false, status: 403, code: 'GPS_STALE', reason: 'Data lokasi GPS sudah kadaluarsa. Silakan klik "Perbarui GPS" dan coba lagi.' };
        }
        if (age < -2 * 60 * 1000) {
          return { valid: false, status: 403, code: 'GPS_CLOCK_SKEW', reason: 'Waktu perangkat tidak sinkron dengan server. Aktifkan pengaturan waktu otomatis di HP.' };
        }
      }
    }
  }

  if (!Array.isArray(locations) || locations.length === 0) {
    return { valid: false, status: 403, code: 'NO_LOCATIONS', reason: 'Belum ada titik lokasi kantor yang dikonfigurasi di sistem.' };
  }

  // 3. Evaluasi Jarak terhadap Semua Lokasi yang Diizinkan
  let matchedLocation = null;
  let matchedDistance = Infinity;
  let matchedEffectiveRadius = 0;
  let matchedTolerance = 0;

  let nearestLocation = null;
  let nearestDistance = Infinity;
  let nearestEffectiveRadius = 0;
  let nearestTolerance = 0;

  for (const loc of locations) {
    const dist = haversineDistance(numLat, numLng, Number(loc.lat), Number(loc.lng));
    const { effectiveRadius, appliedTolerance } = computeEffectiveRadius(loc.radius, numAcc || 0, accuracyTolerance);

    if (dist < nearestDistance) {
      nearestDistance = dist;
      nearestLocation = loc;
      nearestEffectiveRadius = effectiveRadius;
      nearestTolerance = appliedTolerance;
    }

    if (dist <= effectiveRadius && dist < matchedDistance) {
      matchedDistance = dist;
      matchedLocation = loc;
      matchedEffectiveRadius = effectiveRadius;
      matchedTolerance = appliedTolerance;
    }
  }

  if (matchedLocation) {
    return {
      valid: true,
      matchedLocation,
      distance: Math.round(matchedDistance),
      effectiveRadius: Math.round(matchedEffectiveRadius),
      appliedTolerance: matchedTolerance,
      accuracy: numAcc !== null ? Math.round(numAcc) : null,
      lat: numLat,
      lng: numLng,
      flag,
    };
  }

  return {
    valid: false,
    status: 403,
    code: 'OUT_OF_RADIUS',
    nearestLocation,
    distance: Math.round(nearestDistance),
    effectiveRadius: Math.round(nearestEffectiveRadius),
    appliedTolerance: nearestTolerance,
    accuracy: numAcc !== null ? Math.round(numAcc) : null,
    reason: `Anda berada di luar radius area ${nearestLocation?.name || 'kantor'} (jarak ${Math.round(nearestDistance)}m, batas ${Math.round(nearestEffectiveRadius)}m${numAcc ? `, akurasi ±${Math.round(numAcc)}m` : ''}).`,
  };
}

/**
 * Deteksi perpindahan tidak masuk akal (impossible travel) antar dua catatan GPS
 * sebagai lapisan anti-Fake-GPS di sisi server.
 */
function checkImpossibleTravel({ prevLat, prevLng, prevTime, currLat, currLng, currTime, maxSpeedKmh = 200 }) {
  if (
    !Number.isFinite(Number(prevLat)) || !Number.isFinite(Number(prevLng)) ||
    !Number.isFinite(Number(currLat)) || !Number.isFinite(Number(currLng)) ||
    !prevTime || !currTime
  ) {
    return { suspicious: false };
  }
  const dtSeconds = Math.abs(new Date(currTime).getTime() - new Date(prevTime).getTime()) / 1000;
  if (dtSeconds <= 0) return { suspicious: false };

  const distanceMeters = haversineDistance(Number(prevLat), Number(prevLng), Number(currLat), Number(currLng));
  // Abaikan pergeseran < 2 km (bisa karena drift GPS indoor atau beda gerbang pabrik)
  if (distanceMeters < 2000) return { suspicious: false, distanceMeters: Math.round(distanceMeters), speedKmh: 0 };

  const speedKmh = (distanceMeters / 1000) / (dtSeconds / 3600);
  return {
    suspicious: speedKmh > maxSpeedKmh,
    distanceMeters: Math.round(distanceMeters),
    speedKmh: Math.round(speedKmh),
  };
}

module.exports = {
  DEFAULT_MAX_GPS_ACCURACY,
  DEFAULT_GPS_ACCURACY_TOLERANCE,
  ACCURACY_TOLERANCE_FACTOR,
  haversineDistance,
  isWithinGeofence,
  computeEffectiveRadius,
  validateGeofence,
  checkImpossibleTravel,
};
