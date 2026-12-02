export const attendanceStatusLabel = (status) => {
  const labels = {
    not_checked_in: 'Belum Absen',
    present: 'Hadir',
    late: 'Terlambat',
    sick: 'Izin Sakit',
    leave: 'Cuti',
    absent: 'Alpa',
  };
  return labels[status] || status;
};

export const leaveStatusLabel = (status) => {
  const labels = {
    pending: 'Menunggu',
    approved: 'Disetujui',
    rejected: 'Ditolak',
  };
  return labels[status] || status;
};

export const leaveTypeLabel = (type) => {
  const labels = {
    annual: 'Cuti Tahunan',
    sick: 'Izin Sakit',
    maternity: 'Cuti Melahirkan',
    unpaid: 'Cuti Tanpa Gaji',
  };
  return labels[type] || type;
};

export const formatDate = (value) => {
  if (!value) return '-';
  const dateObj = new Date(String(value).includes('T') ? value : `${value}T00:00:00`);
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(dateObj);
};

export const formatDateTime = (value) => {
  if (!value) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(String(value).replace(' ', 'T')));
};

export const parseWibDateTime = (dateStr, timeStr) => {
  if (!dateStr || !timeStr) return null;
  const normalized = String(timeStr).length === 5 ? `${timeStr}:00` : String(timeStr);
  const ms = Date.parse(`${dateStr}T${normalized}+07:00`);
  return Number.isFinite(ms) ? ms : null;
};

export const computeElapsedSeconds = (attendance, nowMs, serverOffsetMs = 0) => {
  if (!attendance?.clockIn) return null;

  const startMs = parseWibDateTime(attendance.date, attendance.clockIn);
  const endMs = attendance.clockOut
    ? parseWibDateTime(attendance.date, attendance.clockOut)
    : nowMs + serverOffsetMs;

  if (startMs !== null && endMs !== null) {
    return Math.max(Math.floor((endMs - startMs) / 1000), 0);
  }

  return attendance.elapsedSeconds ?? null;
};

export const formatLiveDuration = (totalSeconds) => {
  if (totalSeconds === null || totalSeconds === undefined) return '—';
  const safe = Math.max(Math.floor(totalSeconds), 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  if (hrs > 0) {
    return `${hrs} jam ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}d`;
  }
  if (mins > 0) {
    return `${mins} mnt ${String(secs).padStart(2, '0')} dtk`;
  }
  return `${secs} detik`;
};
