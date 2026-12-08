import React from 'react';
import {
  countWorkingDays,
  formatDate,
  formatDateTime,
  formatWibTime,
  leaveStatusLabel,
  leaveTypeLabel,
} from '../../utils/formatters.js';

const SpvLeaveDetailPanel = ({ request, department, onPreviewCertificate }) => {
  const workingDays = countWorkingDays(request.startDate, request.endDate);
  const updatedTime = request.dataUpdatedAt ? formatWibTime(request.dataUpdatedAt) : formatWibTime();
  const isPending = request.status === 'pending';
  const finishState = request.status === 'approved'
    ? 'done'
    : request.status === 'rejected'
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
        <span>ALASAN CUTI</span>
        <p>{request.reason || 'Tidak ada alasan yang dicantumkan.'}</p>
      </div>

      <div className="spv-leave-flow">
        <span>ALUR PERSETUJUAN</span>
        <div>
          <b className="done">Karyawan</b>
          <i>&rarr;</i>
          <b className={isPending ? 'current' : 'done'}>HRD</b>
          <i>&rarr;</i>
          <b className={finishState}>Selesai</b>
        </div>
      </div>

      {request.decisionNotes && (
        <div className="spv-leave-decision-note">
          Catatan HRD: {request.decisionNotes}
        </div>
      )}

      <div className="spv-leave-readonly-actions">
        <button type="button" disabled title="SPV hanya dapat memantau pengajuan">
          Tolak
        </button>
        <button type="button" disabled title="Keputusan pengajuan dilakukan oleh HRD">
          Setujui pengajuan
        </button>
      </div>
      <p className="spv-leave-readonly-note">
        SPV hanya dapat memantau. Keputusan pengajuan dilakukan oleh HRD.
      </p>

      <div className="spv-leave-detail-footer">
        Portal SPV &middot; {department || 'Engineering'} &middot; Data per {updatedTime} WIB
      </div>
    </aside>
  );
};

export default SpvLeaveDetailPanel;
