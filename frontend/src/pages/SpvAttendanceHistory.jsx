import React, { useEffect, useState } from 'react';
import { api } from '../services/api.js';
import SpvOverview from '../components/spv/SpvOverview.jsx';
import { attendanceStatusLabel, formatDate } from '../utils/formatters.js';

const SpvAttendanceHistory = () => {
  const [view, setView] = useState('summary');
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [dashboardData, setDashboardData] = useState(null);
  const [rows, setRows] = useState([]);
  const [members, setMembers] = useState([]);
  const [filters, setFilters] = useState({ start_date: '', end_date: '', employee_id: '', status: '' });
  const [error, setError] = useState('');

  const loadHistory = async (params = {}) => {
    setHistoryLoading(true);
    setError('');
    try {
      const res = await api.getSpvAttendanceHistory(params);
      setRows(res.data || []);
    } catch (err) {
      setError(err.message || 'Gagal memuat riwayat kehadiran tim');
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    Promise.all([
      api.getSpvDashboard(),
      api.getSpvTeam(),
      api.getSpvAttendanceHistory(),
    ])
      .then(([dashRes, teamRes, histRes]) => {
        setDashboardData(dashRes.data || null);
        setMembers(teamRes.data?.members || []);
        setRows(histRes.data || []);
      })
      .catch((err) => setError(err.message || 'Gagal memuat rekap kehadiran tim'))
      .finally(() => setLoading(false));
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    loadHistory(filters);
  };

  const viewToggle = (
    <div className="spv-view-switch" role="tablist" aria-label="Tampilan rekap kehadiran">
      <button
        type="button"
        role="tab"
        aria-selected={view === 'summary'}
        className={`spv-view-switch-btn${view === 'summary' ? ' active' : ''}`}
        onClick={() => setView('summary')}
      >
        Ringkasan
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={view === 'history'}
        className={`spv-view-switch-btn${view === 'history' ? ' active' : ''}`}
        onClick={() => setView('history')}
      >
        Riwayat harian
      </button>
    </div>
  );

  if (loading) {
    return <div className="page"><p className="panel-note">Memuat rekap kehadiran tim...</p></div>;
  }

  if (error && !dashboardData) {
    return <div className="page"><div className="alert error">{error}</div></div>;
  }

  if (view === 'summary') {
    return (
      <SpvOverview
        data={dashboardData}
        title="Rekap kehadiran tim"
        subtitle="Tinjau ringkasan kehadiran dan ketersediaan tim."
        headerRight={viewToggle}
      />
    );
  }

  return (
    <div className="page spv-dashboard">
      <div className="spv-page-header">
        <div>
          <h1 className="spv-page-title">Rekap kehadiran tim</h1>
          <p className="spv-page-subtitle">Catatan absensi historis anggota tim Anda (hanya baca).</p>
        </div>
        {viewToggle}
      </div>

      <section className="spv-card">
        <form onSubmit={handleSubmit} className="inline-filter-form">
          <div className="filter-field">
            <label className="notes-label" htmlFor="spv-start">Dari Tanggal</label>
            <input
              id="spv-start"
              type="date"
              value={filters.start_date}
              onChange={(e) => setFilters({ ...filters, start_date: e.target.value })}
              className="notes-input"
            />
          </div>
          <div className="filter-field">
            <label className="notes-label" htmlFor="spv-end">Sampai Tanggal</label>
            <input
              id="spv-end"
              type="date"
              value={filters.end_date}
              onChange={(e) => setFilters({ ...filters, end_date: e.target.value })}
              className="notes-input"
            />
          </div>
          <div className="filter-field">
            <label className="notes-label" htmlFor="spv-emp">Anggota</label>
            <select
              id="spv-emp"
              value={filters.employee_id}
              onChange={(e) => setFilters({ ...filters, employee_id: e.target.value })}
              className="notes-input"
            >
              <option value="">Semua Anggota</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.fullName}</option>
              ))}
            </select>
          </div>
          <div className="filter-field">
            <label className="notes-label" htmlFor="spv-stat">Status</label>
            <select
              id="spv-stat"
              value={filters.status}
              onChange={(e) => setFilters({ ...filters, status: e.target.value })}
              className="notes-input"
            >
              <option value="">Semua Status</option>
              <option value="present">Hadir</option>
              <option value="late">Terlambat</option>
              <option value="sick">Izin Sakit</option>
              <option value="leave">Cuti</option>
              <option value="absent">Alpa</option>
            </select>
          </div>
          <div className="filter-actions">
            <button type="submit" className="btn-primary">Terapkan</button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                const reset = { start_date: '', end_date: '', employee_id: '', status: '' };
                setFilters(reset);
                loadHistory(reset);
              }}
            >
              Reset
            </button>
          </div>
        </form>
      </section>

      {error && <div className="alert error">{error}</div>}

      <section className="spv-card">
        {historyLoading ? (
          <p className="panel-note">Memuat riwayat kehadiran...</p>
        ) : rows.length === 0 ? (
          <p className="panel-note">Belum ada data kehadiran yang cocok.</p>
        ) : (
          <div className="spv-table-wrap">
            <table className="spv-attendance-table">
              <thead>
                <tr>
                  <th>TANGGAL</th>
                  <th>ANGGOTA</th>
                  <th>CLOCK IN</th>
                  <th>CLOCK OUT</th>
                  <th>METODE</th>
                  <th>STATUS</th>
                  <th>CATATAN</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{formatDate(row.date)}</td>
                    <td>
                      <div className="spv-member-stack">
                        <strong>{row.fullName}</strong>
                        <small>{row.nip}{row.position ? ` · ${row.position}` : ''}</small>
                      </div>
                    </td>
                    <td className="spv-clock-time">{row.clockIn ? String(row.clockIn).slice(0, 5) : '—'}</td>
                    <td className="spv-clock-time">{row.clockOut ? String(row.clockOut).slice(0, 5) : '—'}</td>
                    <td>{row.method ? row.method.toUpperCase() : '—'}</td>
                    <td>
                      <span className={`status-badge status-${row.status}`}>{attendanceStatusLabel(row.status)}</span>
                    </td>
                    <td>{row.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export default SpvAttendanceHistory;
