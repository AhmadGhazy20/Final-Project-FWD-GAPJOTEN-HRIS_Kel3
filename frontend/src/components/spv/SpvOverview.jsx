import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { attendanceLocationDetail, attendanceLocationLabel, leaveTypeLabel } from '../../utils/formatters.js';

const durationDays = (start, end) => {
  const diff = new Date(end) - new Date(start);
  return Math.max(Math.round(diff / 86400000) + 1, 1);
};

const formatCompactDateRange = (startDate, endDate) => {
  if (!startDate) return '-';
  const start = new Date(`${startDate}T00:00:00`);
  const end = endDate ? new Date(`${endDate}T00:00:00`) : start;
  const startMonth = new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(start);
  const endMonth = new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(end);

  if (startDate === endDate || !endDate) {
    return `${start.getDate()} ${startMonth}`;
  }
  if (start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()) {
    return `${start.getDate()}–${end.getDate()} ${endMonth}`;
  }
  return `${start.getDate()} ${startMonth}–${end.getDate()} ${endMonth}`;
};

const sentenceLeaveType = (type) => {
  const label = leaveTypeLabel(type);
  if (!label) return '-';
  return label.charAt(0).toUpperCase() + label.slice(1).toLowerCase();
};

const getAttendanceStatus = (status) => {
  const statuses = {
    present: { label: 'Tepat waktu', tone: 'present' },
    late: { label: 'Terlambat', tone: 'late' },
    sick: { label: 'Izin sakit', tone: 'sick' },
    leave: { label: 'Cuti', tone: 'leave' },
    absent: { label: 'Belum hadir', tone: 'absent' },
    not_checked_in: { label: 'Belum absen', tone: 'not-checked-in' },
  };
  return statuses[status] || statuses.not_checked_in;
};

const SpvOverview = ({
  data,
  title = 'Rekap kehadiran tim',
  subtitle = 'Tinjau ringkasan kehadiran dan ketersediaan tim.',
  headerRight = null,
  showAvailability = true,
  inlineKpiFilter = false,
  attendanceRows = null,
  searchQuery = '',
  recapLinkTo = '/monitoring-absensi',
}) => {
  const [kpiFilter, setKpiFilter] = useState('all');

  const stats = data?.stats || {};
  const spv = data?.spv || {};
  const attendanceSummary = data?.attendanceSummary || {};
  const total = stats.totalMembers || 0;
  const hadir = stats.presentToday || 0;
  const lateToday = stats.lateToday || 0;
  const sickToday = stats.sickToday ?? attendanceSummary.sick ?? 0;
  const leaveToday = stats.leaveToday ?? attendanceSummary.leave ?? 0;
  const sickOrLeaveToday = stats.sickOrLeaveToday ?? (sickToday + leaveToday);
  const percentText = (total ? (hadir / total) * 100 : 0).toFixed(1).replace('.', ',');

  const sourceRows = attendanceRows || data?.todayTeamAttendance || [];
  const weeklyAvailability = data?.weeklyAvailability || [];
  const pendingLeaves = data?.pendingLeaves || [];

  const visibleMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = sourceRows.filter((row) => {
      const matchesKpi = !inlineKpiFilter || kpiFilter === 'all'
        ? true
        : kpiFilter === 'present_today'
          ? (row.status === 'present' || row.status === 'late')
          : kpiFilter === 'late'
            ? row.status === 'late'
            : kpiFilter === 'leave_sick'
              ? (row.status === 'sick' || row.status === 'leave')
              : true;

      const matchesSearch = !q
        || row.fullName?.toLowerCase().includes(q)
        || row.position?.toLowerCase().includes(q)
        || row.nip?.toLowerCase().includes(q);

      return matchesKpi && matchesSearch;
    });

    if ((inlineKpiFilter && kpiFilter !== 'all') || q) {
      return filtered;
    }
    return filtered;
  }, [inlineKpiFilter, kpiFilter, searchQuery, sourceRows]);

  const kpiCards = [
    {
      key: 'all',
      to: '/data-tim',
      label: 'Anggota tim',
      dot: 'cyan',
      value: total,
      note: spv.department || 'Divisi tim',
    },
    {
      key: 'present_today',
      to: '/monitoring-absensi?filter=hadir',
      label: 'Hadir hari ini',
      dot: 'cyan',
      value: hadir,
      note: `${percentText}% dari ${total} anggota`,
    },
    {
      key: 'late',
      to: '/monitoring-absensi?filter=late',
      label: 'Terlambat',
      dot: 'orange',
      value: lateToday,
      note: `Termasuk dalam ${hadir} yang hadir`,
    },
    {
      key: 'leave_sick',
      to: '/pengajuan-cuti-tim',
      label: 'Sedang cuti / izin',
      dot: 'cyan',
      value: sickOrLeaveToday,
      note: `${leaveToday} cuti tahunan · ${sickToday} izin sakit`,
    },
  ];

  const attendanceCard = (
    <section className="spv-card spv-attendance-card">
      <div className="spv-card-header">
        <div>
          <h2 className="spv-card-title">Kehadiran anggota tim</h2>
          <p className="spv-card-subtitle">Pantau status absensi tanpa mengakses data SDM organisasi.</p>
        </div>
        <Link className="spv-card-link" to={recapLinkTo}>
          Lihat rekap tim <span>&rarr;</span>
        </Link>
      </div>

      <div className="spv-table-wrap">
        <table className="spv-attendance-table">
          <thead>
            <tr>
              <th>ANGGOTA</th>
              <th>CLOCK IN</th>
              <th>STATUS</th>
              <th>MODE LOKASI</th>
              <th>LOKASI</th>
            </tr>
          </thead>
          <tbody>
            {visibleMembers.length === 0 ? (
              <tr>
                <td colSpan="5" className="spv-empty-cell">Belum ada data kehadiran anggota tim yang cocok.</td>
              </tr>
            ) : visibleMembers.map((row) => {
              const status = getAttendanceStatus(row.status);
              return (
                <tr key={row.employeeId}>
                  <td>
                    <div className="spv-member-stack">
                      <strong>{row.fullName}</strong>
                      <small>{row.position || row.nip || '-'}</small>
                    </div>
                  </td>
                  <td className="spv-clock-time">{row.clockIn ? String(row.clockIn).slice(0, 5) : '—'}</td>
                  <td>
                    <span className={`spv-status ${status.tone}`}>{status.label}</span>
                  </td>
                  <td>
                    <strong className="spv-location-mode">{attendanceLocationLabel(row.locationMode)}</strong>
                    <small className="table-subtext">{attendanceLocationDetail(row)}</small>
                  </td>
                  <td className="spv-location">{row.location || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="spv-table-footer">
        Menampilkan {visibleMembers.length} dari {total} anggota
      </div>
    </section>
  );

  return (
    <div className="page spv-dashboard">
      <div className="spv-page-header">
        <div>
          <h1 className="spv-page-title">{title}</h1>
          <p className="spv-page-subtitle">{subtitle}</p>
        </div>
        {headerRight}
      </div>

      <div className="spv-kpi-grid">
        {kpiCards.map((card) => (
          inlineKpiFilter ? (
            <button
              key={card.key}
              type="button"
              className={`spv-kpi-card clickable${kpiFilter === card.key ? ' is-active' : ''}`}
              onClick={() => setKpiFilter((prev) => (prev === card.key ? 'all' : card.key))}
            >
              <div className="spv-kpi-heading">
                <span>{card.label}</span>
                <i className={`spv-kpi-dot ${card.dot}`} />
              </div>
              <div className="spv-kpi-value">{card.value}</div>
              <div className="spv-kpi-note">{card.note}</div>
            </button>
          ) : (
            <Link key={card.key} to={card.to} className="spv-kpi-card clickable">
              <div className="spv-kpi-heading">
                <span>{card.label}</span>
                <i className={`spv-kpi-dot ${card.dot}`} />
              </div>
              <div className="spv-kpi-value">{card.value}</div>
              <div className="spv-kpi-note">{card.note}</div>
            </Link>
          )
        ))}
      </div>

      {showAvailability ? (
        <div className="spv-main-grid">
          {attendanceCard}

          <section className="spv-card spv-availability-card">
            <div className="spv-card-header" style={{ marginBottom: '0.55rem' }}>
              <div>
                <h2 className="spv-card-title">Ketersediaan tim</h2>
                <p className="spv-card-subtitle">
                  Rencana kehadiran{data?.weekRangeLabel ? ` • ${data.weekRangeLabel}` : ''}
                </p>
              </div>
            </div>

            <div className="spv-availability-legend">
              <span className="spv-legend-pill present">
                <i /> Hadir
              </span>
              <span className="spv-legend-pill leave">
                <i /> Cuti / izin
              </span>
            </div>

            <div className="spv-weekly-bars">
              {weeklyAvailability.map((day) => {
                const pct = day.totalMembers > 0
                  ? Math.round((day.availableCount / day.totalMembers) * 100)
                  : 0;
                return (
                  <div className="spv-weekly-row" key={day.date || day.day}>
                    <span className={`spv-weekly-day${day.isToday ? ' today' : ''}`}>{day.day}</span>
                    <div className="spv-progress-track">
                      <span
                        className="spv-progress-fill cyan"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <strong className="spv-weekly-ratio">{day.availableCount}/{day.totalMembers}</strong>
                  </div>
                );
              })}
            </div>

            {data?.availabilityNotice && (
              <div className="spv-availability-notice">
                {data.availabilityNotice}
              </div>
            )}
          </section>
        </div>
      ) : (
        attendanceCard
      )}

      <div className="spv-lower-grid">
        <section className="spv-card spv-pending-card">
          <div className="spv-card-header">
            <div>
              <h2 className="spv-card-title">Pengajuan yang perlu ditinjau</h2>
              <p className="spv-card-subtitle">Prioritaskan pengajuan dengan tanggal terdekat.</p>
            </div>
          </div>

          {pendingLeaves.length === 0 ? (
            <p className="spv-empty-note">Semua pengajuan tim sudah diproses.</p>
          ) : (
            <div className="spv-pending-list">
              {pendingLeaves.slice(0, 3).map((leave) => (
                <div className="spv-pending-row" key={leave.id}>
                  <div>
                    <strong>{leave.fullName}</strong>
                    <span>
                      {sentenceLeaveType(leave.leaveType)} &middot; {formatCompactDateRange(leave.startDate, leave.endDate)}
                    </span>
                  </div>
                  <div className="spv-pending-meta">
                    <span>{durationDays(leave.startDate, leave.endDate)} hari</span>
                    <Link to={`/pengajuan-cuti-tim?id=${leave.id}`} className="spv-review-btn">
                      Tinjau <span>&rarr;</span>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="spv-card spv-workspace-card">
          <h2 className="spv-card-title">Ruang kerja supervisor</h2>
          <p className="spv-card-subtitle">Fokus pada tim, bukan administrasi organisasi.</p>
          <ul className="spv-checklist">
            <li className="checked">
              <Link to="/monitoring-absensi" className="spv-checklist-link">Pantau kehadiran {total} anggota tim</Link>
            </li>
            <li className="checked">
              <Link to="/pengajuan-cuti-tim" className="spv-checklist-link">Tinjau cuti &amp; izin tahap pertama</Link>
            </li>
            <li className="checked">
              <Link to="/laporan-tim" className="spv-checklist-link">Unduh rekap kehadiran tim</Link>
            </li>
            <li className="muted">Data master karyawan dikelola HRD</li>
          </ul>
        </section>
      </div>
    </div>
  );
};

export default SpvOverview;
