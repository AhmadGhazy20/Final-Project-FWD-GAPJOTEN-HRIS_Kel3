import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../services/api.js';
import { formatDate, formatDateTime, leaveStatusLabel, leaveTypeLabel } from '../utils/formatters.js';

const durationDays = (start, end) => {
  const diff = new Date(end) - new Date(start);
  return Math.max(Math.round(diff / 86400000) + 1, 1);
};

const SpvLeaveList = ({ category = 'all' }) => {
  const isCombined = category === 'all';
  const [searchParams] = useSearchParams();
  const requestedId = Number(searchParams.get('id')) || null;
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState([]);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [selectedId, setSelectedId] = useState(requestedId);
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('Divisi tim');
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    Promise.all([
      api.getSpvLeaveRequests({ category: isCombined ? '' : category }),
      api.getSpvDashboard(),
    ])
      .then(([leaveRes, dashboardRes]) => {
        const items = leaveRes.data || [];
        setRows(items);
        setDepartment(dashboardRes.data?.spv?.department || 'Divisi tim');
        const matched = requestedId ? items.find((item) => item.id === requestedId) : null;
        if (matched) {
          setSelectedId(matched.id);
          setStatusFilter(matched.status);
        } else {
          setSelectedId((current) => (items.some((item) => item.id === current) ? current : items[0]?.id || null));
        }
      })
      .catch((err) => setError(err.message || 'Gagal memuat data pengajuan'))
      .finally(() => setLoading(false));
  }, [category, isCombined, requestedId]);

  const today = new Date().toISOString().slice(0, 10);

  const filtered = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return rows.filter((row) => {
      const matchesStatus = statusFilter === 'all'
        ? true
        : statusFilter === 'active_today'
          ? (row.status === 'approved' && row.startDate <= today && row.endDate >= today)
          : row.status === statusFilter;
      const matchesSearch = !normalizedSearch
        || row.fullName?.toLowerCase().includes(normalizedSearch)
        || row.nip?.toLowerCase().includes(normalizedSearch)
        || leaveTypeLabel(row.leaveType).toLowerCase().includes(normalizedSearch);
      return matchesStatus && matchesSearch;
    });
  }, [rows, search, statusFilter, today]);

  const selected = filtered.find((row) => row.id === selectedId) || filtered[0] || null;
  const statusCount = (status) => rows.filter((row) => row.status === status).length;
  const activeToday = rows.filter((row) => (
    row.status === 'approved' && row.startDate <= today && row.endDate >= today
  )).length;
  const tabs = [
    { key: 'pending', label: 'Menunggu', count: statusCount('pending') },
    { key: 'approved', label: 'Disetujui', count: statusCount('approved') },
    { key: 'rejected', label: 'Ditolak', count: statusCount('rejected') },
    { key: 'active_today', label: 'Cuti hari ini', count: activeToday },
    { key: 'all', label: 'Semua', count: rows.length },
  ];

  const pageTitle = isCombined ? 'Cuti & izin tim' : 'Izin sakit tim';
  const pageSubtitle = isCombined
    ? 'Tinjau pengajuan dan jaga perencanaan tim tetap berjalan.'
    : 'Pantau pengajuan izin sakit dan dokumen surat dokter anggota tim.';

  return (
    <div className="page spv-leave-page">
      <div className="spv-page-header">
        <div>
          <div className="spv-breadcrumb-label">Portal SPV &middot; Pengajuan tim</div>
          <h1 className="spv-page-title">{pageTitle}</h1>
          <p className="spv-page-subtitle">{pageSubtitle}</p>
        </div>
        <Link to="/riwayat-kehadiran" className="spv-calendar-link">▣ Kalender tim</Link>
      </div>

      <div className="spv-leave-kpi-grid">
        <button
          type="button"
          className={`spv-leave-kpi-card pending clickable${statusFilter === 'pending' ? ' is-active' : ''}`}
          onClick={() => setStatusFilter('pending')}
        >
          <span>Menunggu persetujuan</span>
          <strong>{statusCount('pending')}</strong>
          <small>Perlu ditinjau oleh HRD</small>
        </button>
        <button
          type="button"
          className={`spv-leave-kpi-card approved clickable${statusFilter === 'approved' ? ' is-active' : ''}`}
          onClick={() => setStatusFilter('approved')}
        >
          <span>Disetujui bulan ini</span>
          <strong>{statusCount('approved')}</strong>
          <small>Pengajuan yang sudah diproses</small>
        </button>
        <button
          type="button"
          className={`spv-leave-kpi-card rejected clickable${statusFilter === 'rejected' ? ' is-active' : ''}`}
          onClick={() => setStatusFilter('rejected')}
        >
          <span>Ditolak bulan ini</span>
          <strong>{statusCount('rejected')}</strong>
          <small>Pengajuan tidak memenuhi syarat</small>
        </button>
        <button
          type="button"
          className={`spv-leave-kpi-card active clickable${statusFilter === 'active_today' ? ' is-active' : ''}`}
          onClick={() => setStatusFilter('active_today')}
        >
          <span>Sedang cuti hari ini</span>
          <strong>{activeToday}</strong>
          <small>dari {new Set(rows.map((row) => row.employeeId)).size} anggota tim</small>
        </button>
      </div>

      {error && <div className="alert error">{error}</div>}

      <div className="spv-leave-layout">
        <section className="spv-leave-list-card">
          <div className="spv-leave-section-header">
            <div>
              <h2>Pengajuan tim</h2>
              <span>Divisi yang Anda pimpin</span>
            </div>
            <span className="spv-department-pill">{department}</span>
          </div>

          <div className="spv-leave-tabs">
            {tabs.map((tab) => (
              <button
                type="button"
                key={tab.key}
                className={statusFilter === tab.key ? 'active' : ''}
                onClick={() => setStatusFilter(tab.key)}
              >
                {tab.label} <b>{tab.count}</b>
              </button>
            ))}
          </div>

          <div className="spv-leave-tools">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari nama atau nomor pengajuan..."
              aria-label="Cari pengajuan"
            />
            <button type="button" className="spv-month-button">
              {new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric' }).format(new Date())}⌄
            </button>
          </div>

          <div className="spv-leave-items">
            {loading ? (
              <p className="spv-leave-empty">Memuat pengajuan tim...</p>
            ) : filtered.length === 0 ? (
              <p className="spv-leave-empty">Belum ada pengajuan yang cocok.</p>
            ) : (
              filtered.map((item) => (
                <button
                  type="button"
                  className={`spv-leave-item${selected?.id === item.id ? ' selected' : ''}`}
                  key={item.id}
                  onClick={() => setSelectedId(item.id)}
                >
                  <span className="spv-leave-avatar">{item.fullName?.charAt(0) || 'K'}</span>
                  <span className="spv-leave-item-main">
                    <strong>{item.fullName}</strong>
                    <small>{item.position || item.nip || '-'}</small>
                    <em>{leaveTypeLabel(item.leaveType)} &middot; {formatDate(item.startDate)} - {formatDate(item.endDate)}</em>
                  </span>
                  <span className="spv-leave-item-meta">
                    <b>{durationDays(item.startDate, item.endDate)} hari</b>
                    <small>Detail &rarr;</small>
                  </span>
                </button>
              ))
            )}
          </div>
          {!loading && filtered.length > 0 && (
            <div className="spv-leave-list-footer">Menampilkan {filtered.length} dari {rows.length} pengajuan</div>
          )}
        </section>

        <aside className="spv-leave-detail-card">
          {!selected ? (
            <p className="spv-leave-empty">Pilih pengajuan untuk melihat detail.</p>
          ) : (
            <>
              <div className="spv-leave-detail-header">
                <div>
                  <span>Detail pengajuan</span>
                  <small>{selected.createdAt ? formatDateTime(selected.createdAt) : 'Pengajuan tim'}</small>
                </div>
                <span className={`spv-leave-status ${selected.status}`}>{leaveStatusLabel(selected.status)}</span>
              </div>

              <div className="spv-leave-detail-person">
                <span className="spv-leave-avatar large">{selected.fullName?.charAt(0) || 'K'}</span>
                <div>
                  <h2>{selected.fullName}</h2>
                  <p>{selected.nip} &middot; {selected.position || 'Anggota tim'}</p>
                </div>
              </div>

              <div className="spv-leave-detail-badges">
                <span>{leaveTypeLabel(selected.leaveType)}</span>
                {selected.hasMedicalCertificate && (
                  <button type="button" onClick={() => api.downloadMedicalCertificate(selected.id)}>
                    Lihat surat dokter
                  </button>
                )}
              </div>

              <div className="spv-leave-detail-meta">
                <div><span>TANGGAL PENGAJUAN</span><strong>{formatDateTime(selected.createdAt)}</strong></div>
                <div><span>DURASI</span><strong>{durationDays(selected.startDate, selected.endDate)} hari kerja</strong></div>
              </div>

              <div className="spv-leave-date-box">
                <div><span>{formatDate(selected.startDate)}</span><strong>Mulai cuti</strong></div>
                <b>&rarr;</b>
                <div><span>{formatDate(selected.endDate)}</span><strong>Selesai cuti</strong></div>
              </div>

              <div className="spv-leave-reason">
                <span>ALASAN CUTI</span>
                <p>{selected.reason || 'Tidak ada alasan yang dicantumkan.'}</p>
              </div>

              <div className="spv-leave-flow">
                <span>ALUR PERSETUJUAN</span>
                <div>
                  <b className="done">Karyawan</b>
                  <i>&rarr;</i>
                  <b className={selected.status === 'pending' ? 'current' : 'done'}>HRD</b>
                  <i>&rarr;</i>
                  <b className={selected.status === 'approved' || selected.status === 'rejected' ? selected.status : ''}>Selesai</b>
                </div>
              </div>

              {selected.decisionNotes && (
                <div className="spv-leave-decision-note">
                  Catatan HRD: {selected.decisionNotes}
                </div>
              )}

              <div className="spv-leave-readonly-actions">
                <button type="button" disabled>Tolak</button>
                <button type="button" disabled>✓ Setujui pengajuan</button>
              </div>
              <p className="spv-leave-readonly-note">SPV hanya dapat memantau. Keputusan pengajuan dilakukan oleh HRD.</p>
            </>
          )}
        </aside>
      </div>
    </div>
  );
};

export default SpvLeaveList;
