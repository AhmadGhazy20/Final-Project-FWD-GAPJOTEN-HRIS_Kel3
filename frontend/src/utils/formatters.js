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

export const attendanceLocationLabel = (mode) => {
  if (mode === 'inside_office') return 'Dalam Kantor';
  if (mode === 'outside_office') return 'Luar Kantor';
  return '-';
};

export const attendanceLocationDetail = (row) => {
  const coordinates = row?.latitude !== null && row?.latitude !== undefined
    && row?.longitude !== null && row?.longitude !== undefined
    ? `GPS ${Number(row.latitude).toFixed(7)}, ${Number(row.longitude).toFixed(7)}`
    : null;

  if (row?.locationMode === 'outside_office') {
    return [coordinates, row.outsideReason, row.outsideDuration].filter(Boolean).join(' · ') || '-';
  }

  return [coordinates, row?.distanceMeters !== null && row?.distanceMeters !== undefined
    ? `Jarak ${row.distanceMeters} m`
    : null].filter(Boolean).join(' · ') || '-';
};

export const leaveStatusLabel = (status) => {
  const labels = {
    pending: 'Menunggu SPV',
    spv_approved: 'Menunggu HRD',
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
  const raw = String(value).trim();
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00` : raw.replace(' ', 'T');
  const dateObj = new Date(normalized);
  if (Number.isNaN(dateObj.getTime())) return raw;
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(dateObj);
};

export const countWorkingDays = (start, end) => {
  if (!start || !end) return 1;
  const startDate = new Date(`${String(start).slice(0, 10)}T00:00:00`);
  const endDate = new Date(`${String(end).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) {
    return 1;
  }

  let total = 0;
  const cursor = new Date(startDate);
  while (cursor <= endDate) {
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) total += 1;
    cursor.setDate(cursor.getDate() + 1);
  }
  return Math.max(total, 1);
};

export const formatWibTime = (value = new Date()) => {
  const dateObj = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dateObj.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(dateObj).replace(':', '.');
};

export const formatDateTime = (value) => {
  if (!value) return '-';
  const raw = String(value).trim();
  const dateObj = new Date(raw.replace(' ', 'T'));
  if (Number.isNaN(dateObj.getTime())) return raw;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dateObj);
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

export const formatMinutesShort = (minutes, seconds = 0) => {
  const mins = Number(minutes || 0);
  const secs = Number(seconds || 0);
  if (mins <= 0 && secs <= 0) return '-';
  if (mins <= 0) return `${secs} dtk`;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hrs}j ${rem}m` : `${hrs} jam`;
  }
  return `${mins} mnt`;
};
