import React, { useEffect, useState } from 'react';
import {
  countWorkingDays,
  formatDate,
  formatDateTime,
  formatWibTime,
  leaveStatusLabel,
  leaveTypeLabel,
} from '../../utils/formatters.js';

const SpvLeaveDetailPanel = ({
  request,
  department,
  onPreviewCertificate,
  onDecision,
  saving = false,
  decisionError = '',
}) => {
  const [notes, setNotes] = useState('');

  useEffect(() => {
    setNotes(request.spvDecisionNotes || '');
  }, [request.id, request.spvDecisionNotes]);

  const workingDays = countWorkingDays(request.startDate, request.endDate);
  const updatedTime = request.dataUpdatedAt ? formatWibTime(request.dataUpdatedAt) : formatWibTime();
  const isPending = request.status === 'pending';
  const isWaitingHrd = request.status === 'spv_approved';
  const isRejected = request.status === 'rejected';
  const isRejectedBySpv = isRejected && Boolean(request.spvDecidedAt) && !request.approverName;

  const spvState = isPending ? 'current' : isRejected ? 'rejected' : 'done';
  const hrdState = request.status === 'approved'
    ? 'done'
    : isWaitingHrd
      ? 'current'
      : isRejected && !isRejectedBySpv
        ? 'rejected'
        : '';
  const finishState = request.status === 'approved'
    ? 'done'
    : isRejected
      ? 'rejected'
      : '';

  return (
    <aside className="spv-leave-detail-card" aria-label="Detail pengajuan">
      <div className="spv-leave-detail-header">
        <div>
          <span>Detail pengajuan</span>
          <small>{request.createdAt ? formatDateTime(request.createdAt) : 'Pengajuan tim'}</small>
        </div>
        <span className={`spv-leave-status ${request.status}`}>{leaveStatusLabel(request.status)}</span>
      </div>

      <div className="spv-leave-detail-person">
        <span className="spv-leave-avatar large">{request.fullName?.charAt(0) || 'K'}</span>
        <div>
          <h2>{request.fullName}</h2>
          <p>{request.nip} &middot; {request.position || 'Anggota tim'}</p>
        </div>
      </div>

      <div className="spv-leave-detail-badges">
        <span>{leaveTypeLabel(request.leaveType)}</span>
        {request.hasMedicalCertificate && (
          <button type="button" onClick={() => onPreviewCertificate(request)}>
            Lihat surat dokter
          </button>
        )}
      </div>

      <div className="spv-leave-detail-meta">
        <div>
          <span>TANGGAL PENGAJUAN</span>
          <strong>{request.createdAt ? formatDateTime(request.createdAt) : '-'}</strong>
        </div>
        <div>
          <span>DURASI</span>
          <strong>{workingDays} hari kerja</strong>
        </div>
      </div>

      <div className="spv-leave-date-box">
        <div>
          <span>{formatDate(request.startDate)}</span>
          <strong>Mulai cuti</strong>
        </div>
        <b>&rarr;</b>
        <div>
          <span>{formatDate(request.endDate)}</span>
          <strong>Selesai cuti</strong>
        </div>
      </div>

      <div className="spv-leave-reason">
        <span>ALASAN PENGAJUAN</span>
        <p>{request.reason || 'Tidak ada alasan yang dicantumkan.'}</p>
      </div>

      <div className="spv-leave-flow">
        <span>ALUR PERSETUJUAN</span>
        <div>
          <b className="done">Karyawan</b>
          <i>&rarr;</i>
          <b className={spvState}>SPV</b>
          <i>&rarr;</i>
          <b className={hrdState}>HRD</b>
          <i>&rarr;</i>
          <b className={finishState}>Selesai</b>
        </div>
      </div>

      {request.spvDecisionNotes && (
        <div className="spv-leave-decision-note">
          Catatan SPV: {request.spvDecisionNotes}
        </div>
      )}

      {request.decisionNotes && (
        <div className="spv-leave-decision-note">
          Catatan HRD: {request.decisionNotes}
        </div>
      )}

      {isPending ? (
        <>
          <label className="spv-leave-notes-label" htmlFor={`spv-notes-${request.id}`}>
            Catatan SPV (Opsional)
          </label>
          <textarea
            id={`spv-notes-${request.id}`}
            className="spv-leave-notes-input"
            rows="2"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Contoh: Disetujui, pastikan pekerjaan tim tetap berjalan."
            disabled={saving}
          />
          {decisionError && <p className="spv-leave-decision-error">{decisionError}</p>}
          <div className="spv-leave-actions">
            <button
              type="button"
              className="reject"
              disabled={saving}
              onClick={() => onDecision('rejected', notes)}
            >
              {saving ? 'Memproses...' : 'Tolak'}
            </button>
            <button
              type="button"
              className="approve"
              disabled={saving}
              onClick={() => onDecision('approved', notes)}
            >
              {saving ? 'Memproses...' : 'Setujui pengajuan'}
            </button>
          </div>
          <p className="spv-leave-readonly-note">
            Setelah disetujui SPV, pengajuan otomatis diteruskan ke HRD untuk keputusan akhir.
          </p>
        </>
      ) : (
        <p className="spv-leave-readonly-note">
          {isWaitingHrd
            ? 'Pengajuan sudah disetujui SPV dan sedang menunggu keputusan HRD.'
            : request.status === 'approved'
              ? 'Pengajuan telah disetujui HRD.'
              : isRejected
                ? `Pengajuan ditolak oleh ${isRejectedBySpv ? 'SPV' : 'HRD'}.`
                : 'Pengajuan sudah diproses.'}
        </p>
      )}

      <div className="spv-leave-detail-footer">
        Portal SPV &middot; {department || 'Engineering'} &middot; Data per {updatedTime} WIB
      </div>
    </aside>
  );
};

export default SpvLeaveDetailPanel;
