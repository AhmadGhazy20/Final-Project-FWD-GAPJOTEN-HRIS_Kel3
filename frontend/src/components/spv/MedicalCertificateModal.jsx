import React, { useEffect } from 'react';
import { countWorkingDays, formatDate } from '../../utils/formatters.js';

const DemoMedicalCertificate = ({ request }) => {
  const workingDays = countWorkingDays(request.startDate, request.endDate);

  return (
    <div className="spv-cert-letter">
      <div className="spv-cert-letter-top">
        <div>
          <strong>KLINIK SEHAT SENTOSA</strong>
          <span>Jl. Kesehatan No. 12, Jakarta</span>
        </div>
        <em>Contoh dokumen</em>
      </div>

      <h3>SURAT KETERANGAN SAKIT</h3>
      <p>Yang bertanda tangan di bawah ini menerangkan bahwa:</p>

      <div className="spv-cert-letter-person">
        <div><span>Nama</span><strong>{request.fullName || '-'}</strong></div>
        <div><span>NIP</span><strong>{request.nip || '-'}</strong></div>
        <div><span>Jabatan</span><strong>{request.position || '-'}</strong></div>
      </div>

      <p>
        Berdasarkan hasil pemeriksaan, yang bersangkutan dinyatakan sakit dengan keluhan
        &ldquo;{request.reason || 'kondisi kesehatan menurun'}&rdquo; dan memerlukan istirahat
        selama <strong>{workingDays} hari kerja</strong>, yaitu {formatDate(request.startDate)}
        {' '}sampai {formatDate(request.endDate)}.
      </p>
      <p>Demikian surat keterangan ini dibuat untuk dipergunakan sebagaimana mestinya.</p>

      <div className="spv-cert-letter-signature">
        <span>Jakarta, {formatDate(request.createdAt || request.startDate)}</span>
        <strong>dr. Anindya Pratama</strong>
        <small>No. SIP: 503/1234/2026</small>
      </div>
    </div>
  );
};

const MedicalCertificateModal = ({ state, onClose }) => {
  useEffect(() => {
    if (!state.open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [state.open, onClose]);

  if (!state.open) return null;

  const request = state.request || {};
  const contentType = state.contentType || '';
  const isImage = contentType.startsWith('image/');
  const isPdf = contentType.startsWith('application/pdf');

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-card spv-cert-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Pratinjau surat dokter"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <div className="eyebrow">Dokumen pendukung</div>
            <h2 className="panel-title" style={{ fontSize: '1.15rem' }}>Surat dokter</h2>
            <p className="panel-subtitle">
              {request.fullName || 'Anggota tim'}{request.nip ? ` \u00b7 ${request.nip}` : ''}
            </p>
          </div>
          <button type="button" className="modal-close" aria-label="Tutup pratinjau" onClick={onClose}>
            &times;
          </button>
        </div>

        <div className="spv-cert-body">
          {state.loading ? (
            <div className="spv-cert-state">
              <strong>Memuat surat dokter...</strong>
              <span>Mohon tunggu sebentar.</span>
            </div>
          ) : state.error ? (
            <div className="spv-cert-state is-error">
              <strong>Surat dokter tidak dapat dimuat</strong>
              <span>{state.error}</span>
            </div>
          ) : state.isDemo ? (
            <DemoMedicalCertificate request={request} />
          ) : isImage ? (
            <img className="spv-cert-image" src={state.url} alt={`Surat dokter ${request.fullName || ''}`} />
          ) : isPdf ? (
            <iframe className="spv-cert-frame" src={state.url} title={`Surat dokter ${request.fullName || ''}`} />
          ) : state.text ? (
            <pre className="spv-cert-text">{state.text}</pre>
          ) : (
            <div className="spv-cert-state">
              <strong>Pratinjau tidak tersedia</strong>
              <span>Gunakan tombol di bawah untuk membuka dokumen di tab baru.</span>
            </div>
          )}
        </div>

        <div className="spv-cert-actions">
          {state.url && (
            <a
              className="btn-secondary"
              href={state.url}
              target="_blank"
              rel="noreferrer"
            >
              Buka di tab baru
            </a>
          )}
          {state.url && (
            <a
              className="btn-primary"
              href={state.url}
              download={state.fileName || 'surat-dokter'}
            >
              Unduh
            </a>
          )}
          <button type="button" className="btn-secondary" onClick={onClose}>Tutup</button>
        </div>
      </div>
    </div>
  );
};

export default MedicalCertificateModal;
