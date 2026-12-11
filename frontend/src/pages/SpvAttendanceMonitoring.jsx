import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../services/api.js';
import { attendanceLocationDetail, attendanceLocationLabel, attendanceStatusLabel } from '../utils/formatters.js';

const VALID_FILTERS = ['semua', 'hadir', 'present', 'late', 'not_checked_in', 'sick', 'leave'];

const SpvAttendanceMonitoring = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialFilter = VALID_FILTERS.includes(searchParams.get('filter'))
    ? searchParams.get('filter')
    : 'semua';

  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState(initialFilter);
  const [error, setError] = useState('');

  useEffect(() => {
    const paramFilter = searchParams.get('filter');
    if (paramFilter && VALID_FILTERS.includes(paramFilter)) {
      setFilter(paramFilter);
    } else if (!paramFilter) {
      setFilter('semua');
    }
  }, [searchParams]);

  useEffect(() => {
    const fetchToday = async () => {
      try {
        const res = await api.getSpvAttendanceToday();
        setRows(res.data?.rows || res.data || []);
      } catch (err) {
        setError(err.message || 'Gagal memuat monitoring absensi');
      } finally {
        setLoading(false);
      }
    };

    fetchToday();
  }, []);

  const handleFilterChange = (nextFilter) => {
    setFilter(nextFilter);
    if (nextFilter === 'semua') {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ filter: nextFilter }, { replace: true });
    }
  };

  const filtered = filter === 'semua'
    ? rows
    : filter === 'hadir'
      ? rows.filter((row) => row.status === 'present' || row.status === 'late')
      : rows.filter((row) => row.status === filter);

  return (
    <div className="page spv-dashboard">
      <div className="spv-page-header">
        <div>
          <h1 className="spv-page-title">Monitoring Absensi</h1>
          <p className="spv-page-subtitle">Pantau kehadiran dan keterlambatan anggota tim hari ini (tanpa hak ubah data).</p>
        </div>
        <Link to="/riwayat-kehadiran" className="spv-calendar-link">
          &larr; Rekap kehadiran tim
        </Link>
      </div>

      <div className="filter-bar">
        <div className="filter-tabs">
          {[
            { key: 'semua', label: 'Semua' },
            { key: 'hadir', label: 'Hadir Hari Ini' },
            { key: 'present', label: 'Tepat Waktu' },
            { key: 'late', label: 'Terlambat' },
            { key: 'not_checked_in', label: 'Belum Absen' },
            { key: 'sick', label: 'Izin Sakit' },
            { key: 'leave', label: 'Cuti' },
          ].map((tab) => (
            <button
              type="button"
              key={tab.key}
              className={`filter-tab${filter === tab.key ? ' active' : ''}`}
              onClick={() => handleFilterChange(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="alert error">{error}</div>}

      <section className="spv-card">
        {loading ? (
          <p className="panel-note">Memuat monitoring absensi...</p>
        ) : filtered.length === 0 ? (
          <p className="spv-empty-note">Tidak ada data pada filter ini.</p>
        ) : (
          <div className="spv-table-wrap">
            <table className="spv-attendance-table">
              <thead>
                <tr>
                  <th>ANGGOTA</th>
                  <th>NIP</th>
                  <th>CLOCK IN</th>
                  <th>CLOCK OUT</th>
                  <th>METODE</th>
                  <th>MODE LOKASI</th>
                  <th>STATUS</th>
                  <th>CATATAN</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.employeeId}>
                    <td>
                      <div className="spv-member-stack">
                        <strong>{row.fullName}</strong>
                        <small>{row.position || '-'}</small>
                      </div>
                    </td>
                    <td className="spv-clock-time"><strong>{row.nip}</strong></td>
                    <td className="spv-clock-time">{row.clockIn ? String(row.clockIn).slice(0, 5) : '—'}</td>
                    <td className="spv-clock-time">{row.clockOut ? String(row.clockOut).slice(0, 5) : '—'}</td>
                    <td>{row.method ? row.method.toUpperCase() : '—'}</td>
                    <td>
                      <strong>{attendanceLocationLabel(row.locationMode)}</strong>
                      <small className="table-subtext">{attendanceLocationDetail(row)}</small>
                    </td>
                    <td>
                      <span className={`status-badge status-${row.status}`}>
                        {attendanceStatusLabel(row.status)}
                      </span>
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

export default SpvAttendanceMonitoring;
