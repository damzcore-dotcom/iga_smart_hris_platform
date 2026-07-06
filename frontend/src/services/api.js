const API_BASE = (window.APP_CONFIG && window.APP_CONFIG.API_URL)
  ? (window.APP_CONFIG.API_URL.endsWith('/api') ? window.APP_CONFIG.API_URL : `${window.APP_CONFIG.API_URL}/api`)
  : (import.meta.env.VITE_API_URL && import.meta.env.VITE_API_URL !== '/')
    ? (import.meta.env.VITE_API_URL.endsWith('/api') ? import.meta.env.VITE_API_URL : `${import.meta.env.VITE_API_URL}/api`)
    : `${window.location.protocol}//${window.location.hostname}:5050/api`;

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
  const url = `${API_BASE}${endpoint}`;
  const headers = { 'Content-Type': 'application/json', ...options.headers };

  const token = getAccessToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res = await fetch(url, { ...options, headers });

  // Auto-refresh on 401, but NOT for login requests
  if (res.status === 401 && !endpoint.includes('/auth/login')) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      headers['Authorization'] = `Bearer ${getAccessToken()}`;
      res = await fetch(url, { ...options, headers });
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

  verifyFace: async (descriptor) => {
    const data = await apiFetch('/auth/verify-face', {
      method: 'POST',
      body: JSON.stringify({ descriptor }),
    });
    setTokens(data.accessToken, data.refreshToken);
    setStoredUser(data.user);
    return data;
  },

  changePassword: (currentPassword, newPassword) => apiFetch('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  }),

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
  checkNikDuplicate: (nik) => apiFetch(`/employees/check-nik?nik=${nik}`),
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
  checkIn: (employeeId, mode, lat, lng, accuracy, timestamp, photoData) => apiFetch('/attendance/check-in', { method: 'POST', body: JSON.stringify({ employeeId, mode, lat, lng, accuracy, timestamp, photoData }) }),
  checkOut: (employeeId, photoData, lat, lng) => apiFetch('/attendance/check-out', { method: 'POST', body: JSON.stringify({ employeeId, photoData, lat, lng }) }),
  getSummary: () => apiFetch('/attendance/summary'),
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
  getEmployees: () => apiFetch('/fingerprint/employees'),
  getEmployeeTemplates: (empId) => apiFetch(`/fingerprint/employees/${empId}/templates`),
  getDeviceDetail: (deviceId) => apiFetch(`/fingerprint/devices/${deviceId}/detail`),
  pushUsers: (deviceId, employeeIds) => apiFetch(`/fingerprint/devices/${deviceId}/push`, { method: 'POST', body: JSON.stringify({ employeeIds }) }),
  pullTemplates: (deviceId, uids) => apiFetch(`/fingerprint/devices/${deviceId}/pull`, { method: 'POST', body: JSON.stringify({ uids }) }),
  deleteDeviceUser: (deviceId, uid) => apiFetch(`/fingerprint/devices/${deviceId}/users/${uid}`, { method: 'DELETE' }),
  linkUser: (deviceId, uid, employeeId) => apiFetch(`/fingerprint/devices/${deviceId}/users/${uid}/link`, { method: 'POST', body: JSON.stringify({ employeeId }) }),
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
export const backupAPI = {
  export: () => apiFetch('/backup/export'),
  restore: (backup) => apiFetch('/backup/restore', { method: 'POST', body: JSON.stringify({ backup }) }),
  getSchedule: () => apiFetch('/backup/schedule'),
  updateSchedule: (cfg) => apiFetch('/backup/schedule', { method: 'PUT', body: JSON.stringify(cfg) }),
  runNow: () => apiFetch('/backup/run-now', { method: 'POST' }),
  deleteFile: (name) => apiFetch(`/backup/files/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  browse: (p) => apiFetch(`/backup/browse${p ? `?path=${encodeURIComponent(p)}` : ''}`),
  createFolder: (parent, name) => apiFetch('/backup/browse-create', { method: 'POST', body: JSON.stringify({ parent, name }) }),
  downloadFile: async (name) => {
    const token = getAccessToken();
    const res = await fetch(`${API_BASE}/backup/files/${encodeURIComponent(name)}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) throw new Error('Gagal mengunduh file backup');
    return res.blob();
  },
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

export default api;
