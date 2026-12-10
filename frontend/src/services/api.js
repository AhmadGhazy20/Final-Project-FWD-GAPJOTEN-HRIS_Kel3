const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api';

function buildQuery(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value));
    }
  });
  const queryString = searchParams.toString();
  return queryString ? `?${queryString}` : '';
}

async function request(endpoint, options = {}) {
  const token = localStorage.getItem('token');
  const isFormData = options.body instanceof FormData;

  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token && { Authorization: `Bearer ${token}` }),
    ...options.headers,
  };

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const errorMsg = data?.message || 'Terjadi kesalahan pada request API';
    throw new Error(errorMsg);
  }

  return data;
}

async function fetchMedicalCertificate(leaveId) {
  const token = localStorage.getItem('token');
  const response = await fetch(`${API_BASE_URL}/leave-requests/${leaveId}/medical-certificate`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.message || 'Gagal memuat surat dokter');
  }

  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') || '';
  const fileNameMatch = /filename="?([^";]+)"?/i.exec(disposition);
  let fileName = fileNameMatch?.[1] || `surat-dokter-${leaveId}`;
  try {
    fileName = decodeURIComponent(fileName);
  } catch {
    // Biarkan nama file mentah jika tidak bisa di-decode.
  }

  return {
    blob,
    contentType: response.headers.get('content-type') || blob.type || '',
    fileName,
  };
}

export const api = {
  // Auth & Shared
  login: (credentials) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    }),
  getProfile: () => request('/auth/profile'),
  getAnnouncements: () => request('/announcements'),
  getMedicalCertificate: (leaveId) => fetchMedicalCertificate(leaveId),
  downloadMedicalCertificate: async (leaveId) => {
    const { blob } = await fetchMedicalCertificate(leaveId);
    const url = window.URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => window.URL.revokeObjectURL(url), 10000);
  },

  // Karyawan API
  getKaryawanDashboard: () => request('/karyawan/dashboard'),
  getKaryawanAttendance: (params) => request(`/karyawan/attendance${buildQuery(params)}`),
  verifyKaryawanFace: (payload) =>
    request('/karyawan/attendance/verify-face', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  clockIn: (payload) =>
    request('/karyawan/attendance/clock-in', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  clockOut: (payload) =>
    request('/karyawan/attendance/clock-out', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getKaryawanLeaves: (params) => request(`/karyawan/leave-requests${buildQuery(params)}`),
  submitKaryawanLeave: (formData) =>
    request('/karyawan/leave-requests', {
      method: 'POST',
      body: formData,
    }),
  cancelKaryawanLeave: (id) =>
    request(`/karyawan/leave-requests/${id}`, {
      method: 'DELETE',
    }),
  getKaryawanProfile: () => request('/karyawan/profile'),
  updateKaryawanProfile: (payload) =>
    request('/karyawan/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // SPV API
  getSpvDashboard: () => request('/spv/dashboard'),
  getSpvSelfAttendance: () => request('/spv/attendance/self'),
  verifySpvFace: (payload) =>
    request('/spv/attendance/self/verify-face', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  clockInSpv: (payload) =>
    request('/spv/attendance/self/clock-in', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  clockOutSpv: (payload) =>
    request('/spv/attendance/self/clock-out', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getSpvTeam: () => request('/spv/team'),
  getSpvAttendanceToday: () => request('/spv/attendance/today'),
  getSpvAttendanceHistory: (params) => request(`/spv/attendance/history${buildQuery(params)}`),
  getSpvLeaveRequests: (params) => request(`/spv/leave-requests${buildQuery(params)}`),
  decideSpvLeaveRequest: (id, payload) =>
    request(`/spv/leave-requests/${id}/decision`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getSpvReports: (params) => request(`/spv/reports${buildQuery(params)}`),
  getSpvProfile: () => request('/spv/profile'),
  updateSpvProfile: (payload) =>
    request('/spv/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getSpvSettings: () => request('/spv/settings'),

  // HRD API
  getHrdDashboard: () => request('/hrd/dashboard'),
  getHrdSummaryDetail: (type) => request(`/hrd/summary-detail${buildQuery({ type })}`),
  getHrdEmployees: (params) => request(`/hrd/employees${buildQuery(params)}`),
  createHrdEmployee: (payload) =>
    request('/hrd/employees', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateHrdEmployee: (id, payload) =>
    request(`/hrd/employees/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteHrdEmployee: (id) =>
    request(`/hrd/employees/${id}`, {
      method: 'DELETE',
    }),
  getHrdFaceRegistrations: () => request('/hrd/face-registrations'),
  saveHrdFaceRegistration: (payload) =>
    request('/hrd/face-registrations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteHrdFaceRegistration: (employeeId) =>
    request(`/hrd/face-registrations/${employeeId}`, {
      method: 'DELETE',
    }),
  getHrdAttendance: (params) => request(`/hrd/attendance${buildQuery(params)}`),
  upsertHrdAttendance: (payload) =>
    request('/hrd/attendance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getHrdLeaveRequests: (params) => request(`/hrd/leave-requests${buildQuery(params)}`),
  decideHrdLeaveRequest: (id, payload) =>
    request(`/hrd/leave-requests/${id}/decision`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  createHrdAnnouncement: (payload) =>
    request('/hrd/announcements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateHrdAnnouncement: (id, payload) =>
    request(`/hrd/announcements/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteHrdAnnouncement: (id) =>
    request(`/hrd/announcements/${id}`, {
      method: 'DELETE',
    }),
  getHrdReports: (params) => request(`/hrd/reports${buildQuery(params)}`),
  getHrdSettings: () => request('/hrd/settings'),
  updateHrdSettings: (payload) =>
    request('/hrd/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  createHrdDepartment: (payload) =>
    request('/hrd/departments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createHrdPosition: (payload) =>
    request('/hrd/positions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateHrdAccount: (id, payload) =>
    request(`/hrd/accounts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getHrdProfile: () => request('/hrd/profile'),
  updateHrdProfile: (payload) =>
    request('/hrd/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};
