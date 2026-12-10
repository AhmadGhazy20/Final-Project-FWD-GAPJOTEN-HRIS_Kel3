import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../services/api.js';
import { formatDate, leaveTypeLabel } from '../utils/formatters.js';
import SpvLeaveDetailPanel from '../components/spv/SpvLeaveDetailPanel.jsx';
import MedicalCertificateModal from '../components/spv/MedicalCertificateModal.jsx';
import { SPV_LEAVE_DEMO_ROWS, normalizeSpvLeaveRequest } from '../data/spvLeaveMock.js';

const durationDays = (start, end) => {
  const diff = new Date(end) - new Date(start);
  return Math.max(Math.round(diff / 86400000) + 1, 1);
};

const emptyCertificateState = {
  open: false,
  loading: false,
  error: '',
  isDemo: false,
  request: null,
  url: '',
  contentType: '',
  text: '',
  fileName: '',
};

const SpvLeaveList = ({ category = 'all' }) => {
  const isCombined = category === 'all';
  const [searchParams] = useSearchParams();
  const requestedId = Number(searchParams.get('id')) || null;
  const demoRequested = searchParams.get('demo') === '1';
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState([]);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [selectedId, setSelectedId] = useState(requestedId);
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('Divisi tim');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [decisionSaving, setDecisionSaving] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [demoMode, setDemoMode] = useState(false);
  const [certificate, setCertificate] = useState(emptyCertificateState);
  const certificateUrlRef = useRef(null);
  const certificateRequestRef = useRef(0);

  useEffect(() => () => {
    if (certificateUrlRef.current) {
      window.URL.revokeObjectURL(certificateUrlRef.current);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    setError('');

    const loadDemoRows = () => {
      const fallbackRows = SPV_LEAVE_DEMO_ROWS
        .filter((item) => {
          if (isCombined) return true;
          return category === 'sakit' ? item.leaveType === 'sick' : item.leaveType !== 'sick';
        })
        .map(normalizeSpvLeaveRequest);
      const target = requestedId
        ? fallbackRows.find((item) => item.id === requestedId)
        : fallbackRows[0];
      setRows(fallbackRows);
      setDepartment('Engineering');
      setDemoMode(true);
      setSelectedId(target?.id || null);
      setStatusFilter(target?.status || 'pending');
      setLoading(false);
    };

    // ?demo=1 memaksa data contoh, berguna untuk memverifikasi desain panel
    // tanpa bergantung pada kondisi database backend.
    if (demoRequested) {
      loadDemoRows();
      return;
    }

    Promise.all([
      api.getSpvLeaveRequests({ category: isCombined ? '' : category }),
      api.getSpvDashboard(),
    ])
      .then(([leaveRes, dashboardRes]) => {
        const items = (leaveRes.data || []).map(normalizeSpvLeaveRequest);
        setRows(items);
        setDemoMode(false);
        setDepartment(dashboardRes.data?.spv?.department || 'Divisi tim');
        const matched = requestedId ? items.find((item) => item.id === requestedId) : null;
        if (matched) {
          setSelectedId(matched.id);
          setStatusFilter(matched.status);
        } else {
          setSelectedId((current) => (items.some((item) => item.id === current) ? current : items[0]?.id || null));
        }
      })
      .catch(() => {
        // Fallback mock agar panel tetap dapat dipreview tanpa backend.
        loadDemoRows();
      })
      .finally(() => setLoading(false));
  }, [category, demoRequested, isCombined, requestedId]);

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
    { key: 'pending', label: 'Menunggu SPV', count: statusCount('pending') },
    { key: 'spv_approved', label: 'Menunggu HRD', count: statusCount('spv_approved') },
    { key: 'approved', label: 'Disetujui', count: statusCount('approved') },
    { key: 'rejected', label: 'Ditolak', count: statusCount('rejected') },
    { key: 'active_today', label: 'Cuti hari ini', count: activeToday },
    { key: 'all', label: 'Semua', count: rows.length },
  ];

  const closeCertificate = () => {
    certificateRequestRef.current += 1;
    if (certificateUrlRef.current) {
      window.URL.revokeObjectURL(certificateUrlRef.current);
      certificateUrlRef.current = null;
    }
    setCertificate(emptyCertificateState);
  };

  const handlePreviewCertificate = async (item) => {
    if (!item?.hasMedicalCertificate) return;

    const requestKey = certificateRequestRef.current + 1;
    certificateRequestRef.current = requestKey;

    if (certificateUrlRef.current) {
      window.URL.revokeObjectURL(certificateUrlRef.current);
      certificateUrlRef.current = null;
    }

    if (item.isDemo) {
      setCertificate({
        ...emptyCertificateState,
        open: true,
        isDemo: true,
        request: item,
      });
      return;
    }

    setCertificate({
      ...emptyCertificateState,
      open: true,
      loading: true,
      request: item,
    });

    try {
      const file = await api.getMedicalCertificate(item.id);
      if (certificateRequestRef.current !== requestKey) return;

      const url = window.URL.createObjectURL(file.blob);
      certificateUrlRef.current = url;

      const contentType = (file.contentType || '').toLowerCase();
      const text = contentType.startsWith('text/') ? await file.blob.text() : '';
      if (certificateRequestRef.current !== requestKey) {
        window.URL.revokeObjectURL(url);
        certificateUrlRef.current = null;
        return;
      }

      setCertificate({
        open: true,
        loading: false,
        error: '',
        isDemo: false,
        request: item,
        url,
        contentType,
        text,
        fileName: file.fileName,
      });
    } catch (err) {
      if (certificateRequestRef.current !== requestKey) return;
      setCertificate({
        ...emptyCertificateState,
        open: true,
        request: item,
        error: err.message || 'Gagal membuka surat dokter',
      });
    }
  };

  const handleDecision = async (status, notes) => {
    if (!selected) return;

    setDecisionSaving(true);
    setDecisionError('');
    setFeedback('');

    if (selected.isDemo) {
      const nextStatus = status === 'approved' ? 'spv_approved' : 'rejected';
      setRows((prev) => prev.map((row) => (
        row.id === selected.id
          ? {
              ...row,
              status: nextStatus,
              spvDecisionNotes: notes?.trim() || null,
              spvDecidedAt: new Date().toISOString(),
            }
          : row
      )));
      setStatusFilter(nextStatus);
      setFeedback(status === 'approved'
        ? 'Pengajuan berhasil disetujui SPV dan diteruskan ke HRD.'
        : 'Pengajuan berhasil ditolak oleh SPV.');
      setDecisionSaving(false);
      return;
    }

    try {
      const res = await api.decideSpvLeaveRequest(selected.id, {
        status,
        decision_notes: notes?.trim() || null,
      });
      const updated = normalizeSpvLeaveRequest(res.data || {});
      setRows((prev) => prev.map((row) => (
        row.id === selected.id ? { ...row, ...updated } : row
      )));
      setStatusFilter(updated.status);
      setFeedback(res.message || 'Keputusan SPV berhasil disimpan.');
      window.dispatchEvent(new Event('spv-counts-updated'));
    } catch (err) {
      setDecisionError(err.message || 'Gagal memproses keputusan pengajuan.');
    } finally {
      setDecisionSaving(false);
    }
  };

  const selectRequest = (item) => {
    setSelectedId(item.id);
    setDecisionError('');
    setFeedback('');
  };

  const pageTitle = isCombined ? 'Cuti & izin tim' : 'Izin sakit tim';
  const pageSubtitle = isCombined
    ? 'Tinjau dan setujui pengajuan tim terlebih dahulu sebelum diteruskan ke HRD.'
    : 'Tinjau izin sakit dan dokumen surat dokter anggota tim sebelum diteruskan ke HRD.';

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
          <span>Menunggu persetujuan SPV</span>
          <strong>{statusCount('pending')}</strong>
          <small>Perlu keputusan Anda</small>
        </button>
        <button
          type="button"
          className={`spv-leave-kpi-card waiting clickable${statusFilter === 'spv_approved' ? ' is-active' : ''}`}
          onClick={() => setStatusFilter('spv_approved')}
        >
          <span>Menunggu HRD</span>
          <strong>{statusCount('spv_approved')}</strong>
          <small>Sudah disetujui SPV</small>
        </button>
        <button
          type="button"
          className={`spv-leave-kpi-card approved clickable${statusFilter === 'approved' ? ' is-active' : ''}`}
          onClick={() => setStatusFilter('approved')}
        >
          <span>Disetujui</span>
          <strong>{statusCount('approved')}</strong>
          <small>Sudah disetujui HRD</small>
        </button>
        <button
          type="button"
          className={`spv-leave-kpi-card rejected clickable${statusFilter === 'rejected' ? ' is-active' : ''}`}
          onClick={() => setStatusFilter('rejected')}
        >
          <span>Ditolak</span>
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
      {feedback && <div className="alert success">{feedback}</div>}
      {demoMode && (
        <div className="spv-leave-demo-note">
          <strong>Mode data contoh.</strong>{' '}
          {demoRequested
            ? 'Panel memakai mock data sesuai referensi desain.'
            : 'API backend belum terhubung, panel memakai mock data agar detail pengajuan tetap dapat dipreview.'}
        </div>
      )}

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
                  onClick={() => selectRequest(item)}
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

        {!selected ? (
          <aside className="spv-leave-detail-card">
            <p className="spv-leave-empty">Pilih pengajuan untuk melihat detail.</p>
          </aside>
        ) : (
          <SpvLeaveDetailPanel
            request={selected}
            department={department}
            onPreviewCertificate={handlePreviewCertificate}
            onDecision={handleDecision}
            saving={decisionSaving}
            decisionError={decisionError}
          />
        )}
      </div>

      <MedicalCertificateModal state={certificate} onClose={closeCertificate} />
    </div>
  );
};

export default SpvLeaveList;
