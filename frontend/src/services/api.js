export const getApiBaseUrl = () => {
  const currentHost = (typeof window !== 'undefined' && window.location && window.location.hostname) || 'localhost';
  const currentProto = (typeof window !== 'undefined' && window.location && window.location.protocol) || 'http:';
  const isLocalClient = currentHost === 'localhost' || currentHost === '127.0.0.1';

  // 0. Jika port sudah terverifikasi sebelumnya di sesi ini (hasil auto-failover 5000 <-> 5050), pakai port tersebut
  try {
    const resolvedPort = typeof sessionStorage !== 'undefined' && sessionStorage.getItem('SAP_RESOLVED_API_PORT');
    if (resolvedPort === '5000' || resolvedPort === '5050') {
      return `${currentProto}//${currentHost}:${resolvedPort}/api`;
    }
  } catch { /* ignore storage errors */ }

  // 1. Ambil URL kandidat dari window.APP_CONFIG.API_URL atau import.meta.env.VITE_API_URL
  let candidate = (typeof window !== 'undefined' && window.APP_CONFIG && window.APP_CONFIG.API_URL)
    ? window.APP_CONFIG.API_URL
    : (import.meta.env.VITE_API_URL && import.meta.env.VITE_API_URL !== '/')
      ? import.meta.env.VITE_API_URL
      : '';

  if (candidate && typeof candidate === 'string' && candidate.trim() !== '') {
    candidate = candidate.trim();
    try {
      const parsed = new URL(candidate, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
      const isCandidateLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';

      // Jika browser dibuka dari luar (IP Publik / IP LAN / domain lain) tetapi kandidat URL mengarah ke localhost/127.0.0.1,
      // kita ganti hostname-nya secara otomatis mengikuti IP / domain browser saat ini!
      if (!isLocalClient && isCandidateLocal) {
        const port = parsed.port || '5050';
        return `${currentProto}//${currentHost}:${port}/api`;
      }

      return candidate.endsWith('/api') ? candidate : `${candidate}/api`;
    } catch {
      if (candidate.startsWith('/')) {
        return candidate.endsWith('/api') ? candidate : `${candidate}/api`;
      }
    }
  }

  // 2. Default fallback dinamis: gunakan protokol & hostname browser saat ini dengan port 5050
  return `${currentProto}//${currentHost}:5050/api`;
};

export let API_BASE = getApiBaseUrl();

// Auto-failover antara port :5050 dan :5000 jika salah satu port menolak koneksi (ERR_CONNECTION_REFUSED)
const fetchWithPortFailover = async (endpoint, init = {}) => {
  const url = `${API_BASE}${endpoint}`;
  try {
    return await fetch(url, init);
  } catch (err) {
    let altBase = null;
    let altPort = null;
    if (API_BASE.includes(':5050')) {
      altBase = API_BASE.replace(':5050', ':5000');
      altPort = '5000';
    } else if (API_BASE.includes(':5000')) {
      altBase = API_BASE.replace(':5000', ':5050');
      altPort = '5050';
    }
    if (altBase) {
      const altRes = await fetch(`${altBase}${endpoint}`, init);
      API_BASE = altBase;
      try {
        sessionStorage.setItem('SAP_RESOLVED_API_PORT', altPort);
      } catch { /* ignore */ }
      return altRes;
    }
    throw err;
  }
};

/**
 * Smart Attendance Pro - API Service
 * Handles all HTTP requests with JWT token management
 */

export const getFileUrl = (path) => {
  if (!path) return '';
  if (path.startsWith('http') || path.startsWith('data:')) return path;
  const baseUrl = API_BASE.replace('/api', '');
  return `${baseUrl}${path.startsWith('/') ? path : '/' + path}`;
};

// Base URL AI Engine: default lewat proxy backend (/api/ai-engine) agar bekerja mulus
// baik di domain publik HTTPS (Caddy) maupun LAN/localhost tanpa membuka port 8002.
export const getAiEngineUrl = () => {
  const envUrl = import.meta.env.VITE_AI_ENGINE_URL;
  if (envUrl && typeof envUrl === 'string' && envUrl.trim() !== '' && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1')) {
    return envUrl.replace(/\/$/, '');
  }
  return `${API_BASE.replace(/\/$/, '')}/ai-engine`;
};

// ─── Token Management ────────────────────────────

const getAccessToken = () => sessionStorage.getItem('accessToken');
const getRefreshToken = () => sessionStorage.getItem('refreshToken');

const setTokens = (accessToken, refreshToken) => {
  sessionStorage.setItem('accessToken', accessToken);
  if (refreshToken) sessionStorage.setItem('refreshToken', refreshToken);
};

const clearTokens = () => {
  sessionStorage.removeItem('accessToken');
  sessionStorage.removeItem('refreshToken');
  sessionStorage.removeItem('user');
};

const getStoredUser = () => {
  const u = sessionStorage.getItem('user');
  return u ? JSON.parse(u) : null;
};

const setStoredUser = (user) => {
  sessionStorage.setItem('user', JSON.stringify(user));
};

// ─── Core Fetch Wrapper ──────────────────────────

const apiFetch = async (endpoint, options = {}) => {
  const headers = { 'Content-Type': 'application/json', ...options.headers };

  const token = getAccessToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res = await fetchWithPortFailover(endpoint, { ...options, headers });

  // Auto-refresh on 401, but NOT for login requests
  if (res.status === 401 && !endpoint.includes('/auth/login')) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      headers['Authorization'] = `Bearer ${getAccessToken()}`;
      res = await fetchWithPortFailover(endpoint, { ...options, headers });
    } else {
      clearTokens();
      window.location.href = '/login';
      throw new Error('Session expired');
    }
  }

  const contentType = res.headers.get('content-type');
  let data;
  if (contentType && contentType.includes('application/json')) {
    data = await res.json();
  } else {
    const text = await res.text();
    throw new Error(text || `Server returned ${res.status}`);
  }

  if (!res.ok) throw new Error(data.message || 'API Error');
  return data;
};

let refreshPromise = null;

const refreshAccessToken = async () => {
  // If a refresh is already in progress, return the existing promise
  if (refreshPromise) return refreshPromise;

  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });

      if (!res.ok) throw new Error('Refresh failed');

      const data = await res.json();
      setTokens(data.accessToken, data.refreshToken);
      return true;
    } catch (err) {
      console.error('Session refresh failed:', err.message);
      return false;
    } finally {
      refreshPromise = null; // Reset promise when done
    }
  })();

  return refreshPromise;
};

// ─── Auth API ────────────────────────────────────

export const authAPI = {
  login: async (username, password) => {
    const data = await apiFetch('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setTokens(data.accessToken, data.refreshToken);
    setStoredUser(data.user);
    return data;
  },

  verifyFace: async (descriptor, livenessVerified = false) => {
    const data = await apiFetch('/auth/verify-face', {
      method: 'POST',
      body: JSON.stringify({ descriptor, livenessVerified }),
    });
    setTokens(data.accessToken, data.refreshToken);
    setStoredUser(data.user);
    return data;
  },

  verifySelfFace: async (descriptor, livenessVerified = false) => {
    return apiFetch('/auth/verify-self-face', {
      method: 'POST',
      body: JSON.stringify({ descriptor, livenessVerified }),
    });
  },

  changePassword: async (currentPassword, newPassword) => {
    const data = await apiFetch('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    if (data?.accessToken) {
      setTokens(data.accessToken, data.refreshToken);
    }
    return data;
  },

  getMe: () => apiFetch('/auth/me'),
  getMeStats: () => apiFetch('/auth/me/stats'),

  logout: async () => {
    try { await apiFetch('/auth/logout', { method: 'POST' }); } catch {}
    clearTokens();
  },

  getStoredUser,
  isLoggedIn: () => !!getAccessToken(),
};

// ─── Employee API ────────────────────────────────

export const employeeAPI = {
  getAll: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/employees${q ? `?${q}` : ''}`);
  },
  getById: (id) => apiFetch(`/employees/${id}`),
  getContractsSummary: () => apiFetch('/employees/contracts-summary'),
  getTrainingSummary: () => apiFetch('/employees/training-summary'),
  getContractHistory: (id) => apiFetch(`/employees/${id}/contract-history`),
  create: (data) => apiFetch('/employees', { method: 'POST', body: JSON.stringify(data) }),
  update: (id, data) => apiFetch(`/employees/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  remove: (id) => apiFetch(`/employees/${id}`, { method: 'DELETE' }),
  importExcel: async (file, jobId) => {
    const formData = new FormData();
    formData.append('file', file);
    
    // Use API_BASE to ensure request goes to backend, not frontend
    const token = getAccessToken();
    const res = await fetch(`${API_BASE}/employees/import?jobId=${jobId || ''}`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: formData
    });
    
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'API Error');
    return data;
  },
  getImportProgress: async (jobId) => {
    const token = getAccessToken();
    const res = await fetch(`${API_BASE}/employees/import-progress?jobId=${jobId}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return await res.json();
  },
  checkNikDuplicate: (nik, excludeId) => {
    const q = new URLSearchParams({ nik: String(nik || '').trim() });
    if (excludeId) q.append('excludeId', excludeId);
    return apiFetch(`/employees/check-nik?${q.toString()}`);
  },
  checkFingerIdDuplicate: (fingerPrintId, excludeId) => {
    const q = new URLSearchParams({ fingerPrintId: String(fingerPrintId || '').trim() });
    if (excludeId) q.append('excludeId', excludeId);
    return apiFetch(`/employees/check-finger-id?${q.toString()}`);
  },
  getNextFingerId: () => apiFetch('/employees/next-finger-id'),
  getNextNik: (isBhl) => apiFetch(`/employees/next-nik?isBhl=${isBhl ? 'true' : 'false'}`),
  getMasterOptions: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/employees/master-options${q ? `?${q}` : ''}`);
  },
  batchUpdateShift: (data) => apiFetch('/employees/batch-shift', { method: 'PUT', body: JSON.stringify(data) }),
  batchUpdateSalaryCategory: (data) => apiFetch('/employees/batch-salary-category', { method: 'PUT', body: JSON.stringify(data) }),
  uploadDocument: async (id, file, name, expiryDate, physicalLocator) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('name', name);
    if (expiryDate) formData.append('expiryDate', expiryDate);
    if (physicalLocator) formData.append('physicalLocator', physicalLocator);

    const token = getAccessToken();
    const res = await fetch(`${API_BASE}/employees/${id}/documents`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Gagal mengunggah dokumen');
    return data;
  },
  getDocuments: (id) => apiFetch(`/employees/${id}/documents`),
  deleteDocument: (docId) => apiFetch(`/employees/documents/${docId}`, { method: 'DELETE' }),
  getContractAlerts: () => apiFetch('/employees/alerts/contracts'),
};

// ─── Attendance API ──────────────────────────────

export const attendanceAPI = {
  getAll: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/attendance${q ? `?${q}` : ''}`);
  },
  checkIn: (employeeId, mode, lat, lng, accuracy, timestamp, photoData, extra = {}) =>
    apiFetch('/attendance/check-in', {
      method: 'POST',
      body: JSON.stringify({
        employeeId,
        mode,
        lat,
        lng,
        accuracy,
        timestamp,
        photoData,
        ...(extra || {}),
      }),
    }),
  checkOut: (employeeId, photoData, lat, lng, extra = {}) =>
    apiFetch('/attendance/check-out', {
      method: 'POST',
      body: JSON.stringify({
        employeeId,
        photoData,
        lat,
        lng,
        ...(extra || {}),
      }),
    }),
  getSummary: () => apiFetch('/attendance/summary'),
  getDeptSummary: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/attendance/dept-summary${q ? `?${q}` : ''}`);
  },
  getMonthlyMatrix: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/attendance/monthly-matrix${q ? `?${q}` : ''}`);
  },
  getHistory: (empId, params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/attendance/history/${empId}${q ? `?${q}` : ''}`);
  },
  recalculate: (startDate, endDate) => apiFetch('/attendance/recalculate', { method: 'POST', body: JSON.stringify({ startDate, endDate }) }),
  swapDays: (sourceDate, targetDate) => apiFetch('/attendance/swap-days', { method: 'POST', body: JSON.stringify({ sourceDate, targetDate }) }),
  getMasterOptions: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/attendance/master-options${q ? `?${q}` : ''}`);
  },
  importExcel: async (file, jobId) => {
    const formData = new FormData();
    formData.append('file', file);
    const token = getAccessToken();
    const res = await fetch(`${API_BASE}/attendance/import${jobId ? `?jobId=${jobId}` : ''}`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Import failed');
    return data;
  },
  getImportProgress: async (jobId) => {
    const token = getAccessToken();
    const res = await fetch(`${API_BASE}/attendance/import-progress?jobId=${jobId}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return await res.json();
  },
  getTemplate: async () => {
    const token = getAccessToken();
    const res = await fetch(`${API_BASE}/attendance/template`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) throw new Error('Download failed');
    return { data: await res.blob() };
  },
  update: (id, data) => apiFetch(`/attendance/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  bulkOvertime: (data) => apiFetch('/attendance/bulk-overtime', { method: 'PATCH', body: JSON.stringify(data) }),
  bulkDailyWorkers: (data) => apiFetch('/attendance/bulk-daily-workers', { method: 'POST', body: JSON.stringify(data) }),
  manualCorrection: (data) => apiFetch('/attendance/manual-correction', { method: 'POST', body: JSON.stringify(data) }),
  getOvertimeSummary: (month) => apiFetch(`/attendance/overtime-summary?month=${month}`),
  getBhlSummary: (month) => apiFetch(`/attendance/bhl-summary?month=${month}`),
  getCorrectionHistory: (month) => apiFetch(`/attendance/correction-history?month=${month}`),
};

// ─── BHL Payroll API ──────────────────────────────
export const bhlPayrollAPI = {
  preview: (month) => apiFetch(`/bhl-payroll/preview?month=${month}`),
  list: () => apiFetch('/bhl-payroll/list'),
  generate: (data) => apiFetch('/bhl-payroll/generate', { method: 'POST', body: JSON.stringify(data) }),
  getById: (id) => apiFetch(`/bhl-payroll/${id}`),
  finalize: (id) => apiFetch(`/bhl-payroll/${id}/finalize`, { method: 'PUT' }),
  remove: (id) => apiFetch(`/bhl-payroll/${id}`, { method: 'DELETE' }),
  getSlip: (id, empId) => apiFetch(`/bhl-payroll/${id}/slip/${empId}`),
};

// ─── BHL Schedule API ─────────────────────────────
export const bhlScheduleAPI = {
  getRules: () => apiFetch('/bhl-schedule/rules'),
  upsertRule: (data) => apiFetch('/bhl-schedule/rules', { method: 'POST', body: JSON.stringify(data) }),
  deleteRule: (id) => apiFetch(`/bhl-schedule/rules/${id}`, { method: 'DELETE' }),
};

// ─── BHL Target & Work Output API ─────────────────
export const bhlTargetAPI = {
  getRates: () => apiFetch('/bhl-targets/rates'),
  upsertRate: (data) => apiFetch('/bhl-targets/rates', { method: 'POST', body: JSON.stringify(data) }),
  deleteRate: (id) => apiFetch(`/bhl-targets/rates/${id}`, { method: 'DELETE' }),
  getDaily: (date) => apiFetch(`/bhl-targets/daily?date=${date}`),
  bulkSaveDaily: (data) => apiFetch('/bhl-targets/daily/bulk', { method: 'POST', body: JSON.stringify(data) }),
  getLedger: (month) => apiFetch(`/bhl-targets/ledger?month=${month}`),
};

// ─── Device API ────────────────────────────────────
export const deviceAPI = {
  getAll: () => apiFetch('/devices'),
};

// ─── Dashboard API ─────────────────────────────────
export const dashboardAPI = {
  getStats: () => apiFetch('/dashboard/stats'),
  getWeeklyTrends: () => apiFetch('/dashboard/weekly-trends'),
  getDeptLateness: () => apiFetch('/dashboard/dept-lateness'),
  getRecentLate: () => apiFetch('/dashboard/recent-late'),
  getAdminNotifications: () => apiFetch('/dashboard/notifications'),
};

// ─── Audit Log API ─────────────────────────────────
export const auditLogAPI = {
  getAll: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/audit-logs${q ? `?${q}` : ''}`);
  },
  getStats: () => apiFetch('/audit-logs/stats'),
};

// ─── Settings API ────────────────────────────────

export const settingsAPI = {
  getPublicInfo: () => apiFetch('/settings/public'),
  getAll: () => apiFetch('/settings'),
  update: (data) => apiFetch('/settings', { method: 'PUT', body: JSON.stringify(data) }),
  getLocations: () => apiFetch('/settings/locations'),
  createLocation: (data) => apiFetch('/settings/locations', { method: 'POST', body: JSON.stringify(data) }),
  updateLocation: (id, data) => apiFetch(`/settings/locations/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteLocation: (id) => apiFetch(`/settings/locations/${id}`, { method: 'DELETE' }),
  getShifts: () => apiFetch('/shifts'),
  createShift: (data) => apiFetch('/shifts', { method: 'POST', body: JSON.stringify(data) }),
  updateShift: (id, data) => apiFetch(`/shifts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteShift: (id) => apiFetch(`/shifts/${id}`, { method: 'DELETE' }),
  getLicenseInfo: () => apiFetch('/settings/license-info'),
};

// ─── Users API ───────────────────────────────────

export const userAPI = {
  getAll: () => apiFetch('/users'),
  create: (data) => apiFetch('/users', { method: 'POST', body: JSON.stringify(data) }),
  update: (id, data) => apiFetch(`/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  updateBiometrics: (id, data) => apiFetch(`/users/${id}/biometrics`, { method: 'PUT', body: JSON.stringify(data) }),
  remove: (id) => apiFetch(`/users/${id}`, { method: 'DELETE' }),
  getPermissions: (id) => apiFetch(`/users/${id}/permissions`),
  updatePermissions: (id, permissions) => apiFetch(`/users/${id}/permissions`, { method: 'PUT', body: JSON.stringify({ permissions }) }),
  getEmployeeOptions: () => apiFetch('/users/employee-options'),
  getDepartmentOptions: () => apiFetch('/users/department-options'),
};

// ─── Correction API ──────────────────────────────

export const correctionAPI = {
  create: (data) => apiFetch('/corrections', { method: 'POST', body: JSON.stringify(data) }),
  getAll: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/corrections${q ? `?${q}` : ''}`);
  },
  review: (id, data) => apiFetch(`/corrections/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  getByEmployee: (empId) => apiFetch(`/corrections/employee/${empId}`),
};

// ─── Schedule API ────────────────────────────────

export const scheduleAPI = {
  getAll: () => apiFetch('/shifts'),
  create: (data) => apiFetch('/shifts', { method: 'POST', body: JSON.stringify(data) }),
  getEmployeeShift: (empId) => apiFetch(`/shifts/employee/${empId}`),
  getOverrides: () => apiFetch('/shifts/overrides'),
  createOverrides: (data) => apiFetch('/shifts/overrides', { method: 'POST', body: JSON.stringify(data) }),
  bulkGenerateOverrides: (data) => apiFetch('/shifts/overrides/bulk-generate', { method: 'POST', body: JSON.stringify(data) }),
  deleteOverride: (id) => apiFetch(`/shifts/overrides/${id}`, { method: 'DELETE' }),
};

// ─── Fingerprint API ─────────────────────────────

export const fingerprintAPI = {
  getEmployees: (search = '') => apiFetch('/fingerprint/employees' + (search ? `?search=${encodeURIComponent(search)}` : '')),
  getEmployeeTemplates: (empId) => apiFetch(`/fingerprint/employees/${empId}/templates`),
  getDeviceDetail: (deviceId) => apiFetch(`/fingerprint/devices/${deviceId}/detail`),
  repairLinks: (deviceId, preview = true) => apiFetch(`/fingerprint/devices/${deviceId}/repair-links`, { method: 'POST', body: JSON.stringify({ preview }) }),
  pushUsers: (deviceId, employeeIds) => apiFetch(`/fingerprint/devices/${deviceId}/push`, { method: 'POST', body: JSON.stringify({ employeeIds }) }),
  pullTemplates: (deviceId, uids) => apiFetch(`/fingerprint/devices/${deviceId}/pull`, { method: 'POST', body: JSON.stringify({ uids }) }),
  deleteDeviceUser: (deviceId, uid) => apiFetch(`/fingerprint/devices/${deviceId}/users/${uid}`, { method: 'DELETE' }),
  linkUser: (deviceId, uid, employeeId, syncOtherDevices = true) => apiFetch(`/fingerprint/devices/${deviceId}/users/${uid}/link`, { method: 'POST', body: JSON.stringify({ employeeId, syncOtherDevices }) }),
  unlinkUser: (deviceId, uid, data = {}) => apiFetch(`/fingerprint/devices/${deviceId}/users/${uid}/unlink`, { method: 'DELETE', body: JSON.stringify(data) }),
  updateMachineUser: (deviceId, uid, data) => apiFetch(`/fingerprint/devices/${deviceId}/users/${uid}`, { method: 'PUT', body: JSON.stringify(data) }),
  enrollUser: (deviceId, employeeId, fingerId) => apiFetch(`/fingerprint/devices/${deviceId}/users/enroll`, { method: 'POST', body: JSON.stringify({ employeeId, fingerId }) }),
  verifyEnroll: (deviceId, employeeId, fingerId) => apiFetch(`/fingerprint/devices/${deviceId}/users/enroll/verify`, { method: 'POST', body: JSON.stringify({ employeeId, fingerId }) }),
  clearLogs: (deviceId) => apiFetch(`/devices/${deviceId}/clear-logs`, { method: 'POST' }),
};

// ─── Notification API ────────────────────────────

export const notificationAPI = {
  getByEmployee: (empId) => apiFetch(`/notifications/${empId}`),
  markAsRead: (id) => apiFetch(`/notifications/${id}/read`, { method: 'PUT' }),
  getPublicKey: () => apiFetch('/notifications/vapid-public-key'),
  registerToken: (subscription, platform = 'web') => apiFetch('/notifications/register-token', {
    method: 'POST',
    body: JSON.stringify({ subscription, platform })
  }),
};

// ─── Announcement API ────────────────────────────
export const announcementAPI = {
  getAll: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/announcements${q ? `?${q}` : ''}`);
  },
  create: (data) => apiFetch('/announcements', { method: 'POST', body: JSON.stringify(data) }),
  update: (id, data) => apiFetch(`/announcements/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  remove: (id) => apiFetch(`/announcements/${id}`, { method: 'DELETE' }),
};

// ─── Leave API ───────────────────────────────────
export const leaveAPI = {
  create: (data) => apiFetch('/leave', { method: 'POST', body: JSON.stringify(data) }),
  getAll: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/leave${q ? `?${q}` : ''}`);
  },
  getByEmployee: (empId) => apiFetch(`/leave/employee/${empId}`),
  review: (id, data) => apiFetch(`/leave/${id}/review`, { method: 'PUT', body: JSON.stringify(data) }),
  massApply: (data) => apiFetch('/leave/mass', { method: 'POST', body: JSON.stringify(data) }),
  getMassLeaves: () => apiFetch('/leave/mass'),
  cancel: (id) => apiFetch(`/leave/${id}/cancel`, { method: 'PUT' }),
};

// ─── Backup API ──────────────────────────────────
const fetchBlobWithAuth = async (endpoint, errorMessage = 'Gagal mengunduh file backup') => {
  let res = await fetchWithPortFailover(endpoint, {
    headers: { 'Authorization': `Bearer ${getAccessToken()}` }
  });
  if (res.status === 401) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      res = await fetchWithPortFailover(endpoint, {
        headers: { 'Authorization': `Bearer ${getAccessToken()}` }
      });
    } else {
      clearTokens();
      window.location.href = '/login';
      throw new Error('Session expired');
    }
  }
  if (!res.ok) {
    let msg = errorMessage;
    try {
      const errData = await res.json();
      if (errData?.message) msg = errData.message;
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  return res.blob();
};

export const backupAPI = {
  export: () => apiFetch('/backup/export'),
  exportBlob: () => fetchBlobWithAuth('/backup/export', 'Gagal mengekspor cadangan database'),
  restore: (backup) => apiFetch('/backup/restore', { method: 'POST', body: JSON.stringify({ backup }) }),
  restoreServerFile: (name) => apiFetch(`/backup/files/${encodeURIComponent(name)}/restore`, { method: 'POST' }),
  getSchedule: () => apiFetch('/backup/schedule'),
  updateSchedule: (cfg) => apiFetch('/backup/schedule', { method: 'PUT', body: JSON.stringify(cfg) }),
  runNow: () => apiFetch('/backup/run-now', { method: 'POST' }),
  deleteFile: (name) => apiFetch(`/backup/files/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  browse: (p) => apiFetch(`/backup/browse${p ? `?path=${encodeURIComponent(p)}` : ''}`),
  createFolder: (parent, name) => apiFetch('/backup/browse-create', { method: 'POST', body: JSON.stringify({ parent, name }) }),
  downloadFile: (name) => fetchBlobWithAuth(`/backup/files/${encodeURIComponent(name)}`, 'Gagal mengunduh file backup'),
};

// ─── Manager API ─────────────────────────────────
export const managerAPI = {
  getDashboard: () => apiFetch('/manager/dashboard'),
  getAttendance: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/manager/attendance${q ? `?${q}` : ''}`);
  },
  getAttendanceOptions: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/manager/attendance-options${q ? `?${q}` : ''}`);
  },
  getLeaveRequests: () => apiFetch('/manager/leave-requests'),
  updateLeaveRequest: (id, status, reviewNote) => apiFetch(`/manager/leave-requests/${id}`, { method: 'PUT', body: JSON.stringify({ status, reviewNote }) }),
  getWeeklyTrends: () => apiFetch('/manager/weekly-trends'),
  getRecentLate: () => apiFetch('/manager/recent-late'),
};

// ─── Direktur API ─────────────────────────────────
export const direkturAPI = {
  getStats: () => apiFetch('/direktur/stats'),
  getAttendance: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/direktur/attendance${q ? `?${q}` : ''}`);
  },
  getLeave: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/direktur/leave${q ? `?${q}` : ''}`);
  },
  getDepartments: () => apiFetch('/direktur/departments'),
  getAttendanceOptions: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/direktur/attendance-options${q ? `?${q}` : ''}`);
  },
};

// ─── Payroll API ─────────────────────────────────
export const payrollAPI = {
  // Config
  getConfig: () => apiFetch('/payroll/config'),
  updateConfig: (data) => apiFetch('/payroll/config', { method: 'PUT', body: JSON.stringify(data) }),
  // Salary Components
  getComponents: () => apiFetch('/payroll/components'),
  createComponent: (data) => apiFetch('/payroll/components', { method: 'POST', body: JSON.stringify(data) }),
  updateComponent: (id, data) => apiFetch(`/payroll/components/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteComponent: (id) => apiFetch(`/payroll/components/${id}`, { method: 'DELETE' }),
  // Overtime Rules
  getOvertimeRules: () => apiFetch('/payroll/overtime-rules'),
  createOvertimeRule: (data) => apiFetch('/payroll/overtime-rules', { method: 'POST', body: JSON.stringify(data) }),
  updateOvertimeRule: (id, data) => apiFetch(`/payroll/overtime-rules/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteOvertimeRule: (id) => apiFetch(`/payroll/overtime-rules/${id}`, { method: 'DELETE' }),
  // Employee Salary
  getEmployeeSalaries: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/payroll/employee-salary${q ? `?${q}` : ''}`);
  },
  getEmployeeSalary: (empId) => apiFetch(`/payroll/employee-salary/${empId}`),
  setEmployeeSalary: (empId, data) => apiFetch(`/payroll/employee-salary/${empId}`, { method: 'PUT', body: JSON.stringify(data) }),
  batchSetSalary: (data) => apiFetch('/payroll/employee-salary/batch', { method: 'PUT', body: JSON.stringify(data) }),
  // PKWT
  getPkwtAlerts: () => apiFetch('/payroll/pkwt-alerts'),
  // Position Allowance Matrix
  getPositionAllowances: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/payroll/position-allowances${q ? `?${q}` : ''}`);
  },
  getPositionAllowanceMatrix: () => apiFetch('/payroll/position-allowance-matrix'),
  upsertPositionAllowance: (data) => apiFetch('/payroll/position-allowances', { method: 'PUT', body: JSON.stringify(data) }),
  batchUpsertPositionAllowances: (data) => apiFetch('/payroll/position-allowances/batch', { method: 'PUT', body: JSON.stringify(data) }),
  deletePositionAllowance: (id) => apiFetch(`/payroll/position-allowances/${id}`, { method: 'DELETE' }),
  // Payroll Operations
  getAll: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/payroll/list${q ? `?${q}` : ''}`);
  },
  getById: (id) => apiFetch(`/payroll/detail/${id}`),
  generate: (data) => apiFetch('/payroll/generate', { method: 'POST', body: JSON.stringify(data) }),
  submitForApproval: (id) => apiFetch(`/payroll/${id}/submit`, { method: 'PUT' }),
  approve: (id) => apiFetch(`/payroll/${id}/approve`, { method: 'PUT' }),
  reject: (id, data) => apiFetch(`/payroll/${id}/reject`, { method: 'PUT', body: JSON.stringify(data) }),
  finalize: (id) => apiFetch(`/payroll/${id}/finalize`, { method: 'PUT' }),
  cancel: (id) => apiFetch(`/payroll/${id}/cancel`, { method: 'PUT' }),
  exportExcel: async (id, lang = 'id') => {
    const token = getAccessToken();
    const res = await fetch(`${API_BASE}/payroll/${id}/export-excel?lang=${lang}`, {
      headers: { 'Authorization': `Bearer ${token}` },
    });
    if (!res.ok) throw new Error('Export failed');
    return { data: await res.blob(), filename: res.headers.get('content-disposition')?.split('filename=')[1] || `payroll.xlsx` };
  },
  getSlip: (payrollId, empId) => apiFetch(`/payroll/${payrollId}/slip/${empId}`),
  getMySlips: (empId) => apiFetch(`/payroll/my-slips/${empId}`),
  getSummary: () => apiFetch('/payroll/summary'),
};

// ─── Default API helper (axios-like interface) ────
// Used by director pages: api.get('/direktur/...')
const api = {
  get: (endpoint, options = {}) => {
    const { params, ...rest } = options;
    const q = params ? new URLSearchParams(params).toString() : '';
    return apiFetch(`${endpoint}${q ? `?${q}` : ''}`, rest).then(data => ({ data }));
  },
  post: (endpoint, body, options = {}) =>
    apiFetch(endpoint, { method: 'POST', body: JSON.stringify(body), ...options }).then(data => ({ data })),
  put: (endpoint, body, options = {}) =>
    apiFetch(endpoint, { method: 'PUT', body: JSON.stringify(body), ...options }).then(data => ({ data })),
  delete: (endpoint, options = {}) =>
    apiFetch(endpoint, { method: 'DELETE', ...options }).then(data => ({ data })),
};

// ─── Calendar API ────────────────────────────────

export const calendarAPI = {
  getAll: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/calendar${q ? `?${q}` : ''}`);
  },
  upsert: (data) => apiFetch('/calendar/upsert', { method: 'POST', body: JSON.stringify(data) }),
  remove: (id) => apiFetch(`/calendar/${id}`, { method: 'DELETE' }),
};

// ─── Claims / Reimbursement API ──────────────────
export const claimAPI = {
  create: async (title, category, amount, file) => {
    const formData = new FormData();
    formData.append('title', title);
    formData.append('category', category);
    formData.append('amount', amount);
    formData.append('receipt', file);

    const token = getAccessToken();
    const res = await fetch(`${API_BASE}/claims`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Gagal mengirim pengajuan klaim');
    return data;
  },
  getAll: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/claims${q ? `?${q}` : ''}`);
  },
  review: (id, status, reviewNote) => apiFetch(`/claims/${id}/review`, {
    method: 'PUT',
    body: JSON.stringify({ status, reviewNote })
  }),
  remove: (id) => apiFetch(`/claims/${id}`, { method: 'DELETE' })
};

// ─── ESS Profile Updates API ─────────────────────
export const profileUpdateAPI = {
  submit: async (fieldName, newValue, file) => {
    const formData = new FormData();
    formData.append('fieldName', fieldName);
    formData.append('newValue', newValue);
    if (file) formData.append('document', file);

    const token = getAccessToken();
    const res = await fetch(`${API_BASE}/profile-updates`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Gagal mengirim pengajuan pembaruan profil');
    return data;
  },
  getAll: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/profile-updates${q ? `?${q}` : ''}`);
  },
  review: (id, status, reviewNote) => apiFetch(`/profile-updates/${id}/review`, {
    method: 'PUT',
    body: JSON.stringify({ status, reviewNote })
  })
};

// ─── KPI Evaluation API ──────────────────────────
export const kpiAPI = {
  submit: (data) => apiFetch('/kpi', { method: 'POST', body: JSON.stringify(data) }),
  getAll: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiFetch(`/kpi${q ? `?${q}` : ''}`);
  },
  getStats: (period) => apiFetch(`/kpi/stats?period=${period}`),
  getAttendancePercentage: (employeeId, period) => apiFetch(`/kpi/attendance-percentage?employeeId=${employeeId}&period=${period}`),
  review: (id, status, reviewNote) => apiFetch(`/kpi/${id}/review`, {
    method: 'PUT',
    body: JSON.stringify({ status, reviewNote })
  })
};

// ─── Export Engine API (Fase 4) ──────────────────
export const exportAPI = {
  preview: (payload) => apiFetch('/export/preview', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),

  exportAttendance: async (payload) => {
    const url = `${API_BASE}/export/attendance`;
    const token = getAccessToken();
    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {})
    };

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });

    if (res.status === 202) {
      return await res.json();
    }

    if (!res.ok) {
      let errMsg = 'Gagal membuat file export.';
      try {
        const errJson = await res.json();
        errMsg = errJson.message || errMsg;
      } catch {
        errMsg = (await res.text()) || errMsg;
      }
      throw new Error(errMsg);
    }

    const blob = await res.blob();
    const disposition = res.headers.get('content-disposition');
    let fileName = 'export_absensi.xlsx';
    if (disposition && disposition.includes('filename=')) {
      const match = disposition.match(/filename="?([^"]+)"?/);
      if (match && match[1]) fileName = match[1];
    }

    const blobUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(blobUrl);

    return { success: true, fileName };
  },

  getJobStatus: (jobId) => apiFetch(`/export/jobs/${jobId}`),

  downloadJob: async (jobId) => {
    const url = `${API_BASE}/export/jobs/${jobId}/download`;
    const token = getAccessToken();
    const headers = {
      ...(token ? { 'Authorization': `Bearer ${token}` } : {})
    };

    const res = await fetch(url, { headers });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.message || 'Gagal mengunduh file.');
    }

    const blob = await res.blob();
    const disposition = res.headers.get('content-disposition');
    let fileName = 'export_absensi.xlsx';
    if (disposition && disposition.includes('filename=')) {
      const match = disposition.match(/filename="?([^"]+)"?/);
      if (match && match[1]) fileName = match[1];
    }

    const blobUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(blobUrl);

    return { success: true, fileName };
  },

  getPresets: () => apiFetch('/export/presets'),
  savePreset: (data) => apiFetch('/export/presets', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  deletePreset: (id) => apiFetch(`/export/presets/${id}`, {
    method: 'DELETE'
  })
};

export default api;
