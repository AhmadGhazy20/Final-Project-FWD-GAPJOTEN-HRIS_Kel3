import React, { useEffect, useRef, useState } from 'react';
import { api } from '../services/api.js';
import { useAuth } from '../hooks/useAuth.js';
import { useLiveDuration } from '../hooks/useLiveDuration.js';
import { extractFaceDescriptor, loadFaceModels } from '../utils/faceSignature.js';
import { attendanceStatusLabel, formatDateTime } from '../utils/formatters.js';

const FaceAttendance = () => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  const [now, setNow] = useState(new Date());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [capturedImage, setCapturedImage] = useState('');
  const [faceSignature, setFaceSignature] = useState('');
  const [matchResult, setMatchResult] = useState(null);
  const [lastMatchScore, setLastMatchScore] = useState(null);
  const [livenessVerified, setLivenessVerified] = useState(false);
  const [useAlternative, setUseAlternative] = useState(false);
  const [notes, setNotes] = useState('');
  const [earlyModalOpen, setEarlyModalOpen] = useState(false);
  const [earlyReason, setEarlyReason] = useState('');
  const [earlyError, setEarlyError] = useState('');
  const [feedback, setFeedback] = useState({ message: '', error: '' });
  const { user } = useAuth();
  const isSpv = user?.role === 'spv';

  const loadAttendance = async () => {
    try {
      const res = isSpv ? await api.getSpvSelfAttendance() : await api.getKaryawanAttendance();
      setData(res.data);
      const savedScore = res.data?.today?.faceMatchScore;
      if (savedScore !== null && savedScore !== undefined) {
        setLastMatchScore(savedScore);
      }
    } catch (err) {
      setFeedback({ message: '', error: err.message });
    } finally {
      setLoading(false);
    }
  };

  const stopCamera = () => {
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setVideoReady(false);
  };

  useEffect(() => {
    loadAttendance();
    loadFaceModels()
      .then(() => setModelsReady(true))
      .catch(() => {});
    const timer = setInterval(() => setNow(new Date()), 15000);

    return () => {
      clearInterval(timer);
      stopCamera();
    };
  }, [isSpv]);

  useEffect(() => {
    if (!cameraActive || !videoRef.current || !streamRef.current) return undefined;

    const video = videoRef.current;
    video.srcObject = streamRef.current;

    const markReady = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setVideoReady(true);
      }
    };

    video.addEventListener('loadedmetadata', markReady);
    video.addEventListener('canplay', markReady);
    video.play().then(markReady).catch(() => {});

    return () => {
      video.removeEventListener('loadedmetadata', markReady);
      video.removeEventListener('canplay', markReady);
    };
  }, [cameraActive]);

  const startCamera = async () => {
    stopCamera();
    setCameraError('');
    setFeedback({ message: '', error: '' });
    setCapturedImage('');
    setFaceSignature('');
    setMatchResult(null);
    setLivenessVerified(false);
    setUseAlternative(false);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Browser atau alamat URL saat ini tidak mendukung akses kamera. Gunakan localhost atau aktifkan Prosedur Alternatif.');
      setUseAlternative(true);
      return;
    }

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      streamRef.current = stream;
      setCameraActive(true);
    } catch (err) {
      const msg = err?.name === 'NotAllowedError'
        ? 'Izin akses kamera ditolak oleh browser. Izinkan kamera di ikon gembok/kamera address bar atau gunakan Prosedur Alternatif.'
        : err?.name === 'NotFoundError'
          ? 'Kamera tidak ditemukan pada perangkat ini. Silakan gunakan Prosedur Alternatif.'
          : err?.name === 'NotReadableError'
            ? 'Kamera sedang digunakan oleh aplikasi lain. Tutup aplikasi tersebut atau gunakan Prosedur Alternatif.'
            : `Kamera gagal dibuka (${err?.message || 'error tidak diketahui'}). Gunakan Prosedur Alternatif jika kendala berlanjut.`;

      setCameraError(msg);
      setUseAlternative(true);
    }
  };

  const captureAndVerifyFace = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError('Stream video kamera belum siap. Tunggu 1 detik atau ulangi Aktifkan Kamera.');
      return;
    }

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    ctx.restore();

    const preview = canvas.toDataURL('image/jpeg', 0.88);
    setCapturedImage(preview);
    stopCamera();

    setVerifying(true);
    setFeedback({ message: '', error: '' });
    setMatchResult(null);
    setLivenessVerified(false);
    setFaceSignature('');

    try {
      const { signature } = await extractFaceDescriptor(canvas);
      setModelsReady(true);
      setFaceSignature(signature);

      const res = isSpv
        ? await api.verifySpvFace({ face_signature: signature })
        : await api.verifyKaryawanFace({ face_signature: signature });
      setMatchResult(res.data || { matched: true, message: res.message });
      if (res.data?.score !== null && res.data?.score !== undefined) {
        setLastMatchScore(res.data.score);
      }
      setLivenessVerified(true);
    } catch (err) {
      setMatchResult({ matched: false, message: err.message });
      setLivenessVerified(false);
      setFeedback({ message: '', error: err.message || 'Verifikasi wajah tidak cocok.' });
    } finally {
      setVerifying(false);
    }
  };

  const workEnd = data?.settings?.workEnd || '17:00';

  const getCurrentWibTime = () => new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());

  const submitClock = async (action, earlyLeaveReason = null) => {
    setSaving(true);
    setFeedback({ message: '', error: '' });

    const method = useAlternative ? 'manual' : 'face';
    const livenessPassed = method === 'face' ? livenessVerified : false;

    if (method === 'face' && (!livenessPassed || !faceSignature)) {
      setFeedback({ message: '', error: 'Silakan aktifkan kamera dan selesaikan pencocokan wajah terlebih dahulu.' });
      setSaving(false);
      return;
    }

    if (action === 'out' && !isSpv && !earlyLeaveReason) {
      const wibNow = getCurrentWibTime();
      if (wibNow < workEnd) {
        setEarlyError('');
        setEarlyModalOpen(true);
        setSaving(false);
        return;
      }
    }

    try {
      const payload = {
        method,
        liveness_passed: livenessPassed,
        ...(method === 'face' ? { face_signature: faceSignature } : {}),
        notes: notes || null,
        ...(earlyLeaveReason ? { early_leave_reason: earlyLeaveReason } : {}),
      };
      const res = action === 'in'
        ? (isSpv ? await api.clockInSpv(payload) : await api.clockIn(payload))
        : (isSpv ? await api.clockOutSpv(payload) : await api.clockOut(payload));

      if (res.data?.faceMatchScore !== null && res.data?.faceMatchScore !== undefined) {
        setLastMatchScore(res.data.faceMatchScore);
      }
      setFeedback({ message: res.message, error: '' });
      setNotes('');
      setEarlyModalOpen(false);
      setEarlyReason('');
      setEarlyError('');
      setCapturedImage('');
      setFaceSignature('');
      setMatchResult(null);
      setLivenessVerified(false);
      await loadAttendance();
      if (!isSpv) {
        window.dispatchEvent(new Event('karyawan-counts-updated'));
      }
    } catch (err) {
      setFeedback({ message: '', error: err.message });
    } finally {
      setSaving(false);
    }
  };

  const today = data?.today || {};
  const { formattedDuration: liveDuration } = useLiveDuration(!isSpv ? today : null);
  const faceReg = data?.faceRegistration || {};
  const allowAlternative = data?.settings?.allowAlternativeAttendance ?? true;
  const lateDeadline = data?.settings?.lateDeadline || '08:00';
  const overtimeStart = data?.settings?.overtimeStart || '18:00';
  const hasClockIn = Boolean(today.clockIn);
  const hasClockOut = Boolean(today.clockOut);
  const displayedScore = matchResult?.score ?? lastMatchScore ?? today.faceMatchScore ?? null;
  const readyForSubmit = useAlternative || livenessVerified;
  const formattedToday = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);

  return (
    <div className={`page ${isSpv ? 'spv-attendance-page' : ''}`}>
      <div className="page-header">
        <div>
          <div className="eyebrow">{isSpv ? 'Portal SPV' : 'Absensi Pengenalan Wajah'}</div>
          <h1 className="page-title">{isSpv ? 'Absensi saya' : 'Absensi Wajah'}</h1>
          <p className="page-subtitle">
            {isSpv
              ? 'Mulai hari produktif Anda dengan absensi yang aman dan mudah.'
              : 'Verifikasi wajah melalui kamera perangkat dan pencocokan dengan data Face Registration HRD sebelum Clock In / Clock Out.'}
          </p>
        </div>
        {isSpv && <span className="spv-camera-ready-pill"><span /> Kamera siap</span>}
      </div>

      {!isSpv && (
        <section className="hero-card">
          <div>
            <h2 className="hero-title">{formattedToday}</h2>
            <p className="hero-subtitle">Waktu acuan dicatat oleh server &middot; Batas telat {lateDeadline} WIB &middot; Lembur &gt; {overtimeStart} WIB</p>
          </div>
          <div className="clock-display">
            {now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
          </div>
        </section>
      )}

      {feedback.message && <div className="alert success">{feedback.message}</div>}
      {feedback.error && <div className="alert error">{feedback.error}</div>}
      {cameraError && <div className="alert error">{cameraError}</div>}

      <div className={`dashboard-grid ${isSpv ? 'spv-attendance-grid' : ''}`}>
        <section className={`panel ${isSpv ? 'spv-camera-card' : ''}`}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">{isSpv ? 'Verifikasi kehadiran' : '1. Verifikasi Wajah & Liveness'}</h2>
              <p className="panel-subtitle">
                {isSpv
                  ? 'Pastikan wajah terlihat jelas berada di dalam bingkai.'
                  : hasClockIn && hasClockOut
                    ? 'Absensi Clock In dan Clock Out hari ini sudah lengkap.'
                    : 'Izinkan kamera untuk menangkap wajah dan mencocokkan dengan data HRD.'}
              </p>
            </div>
            {!isSpv && (
              <span className={`status-badge status-${today.status || 'not_checked_in'}`}>
                {attendanceStatusLabel(today.status)}
              </span>
            )}
          </div>

          <div
            className={isSpv ? 'spv-camera-stage' : ''}
            style={{
              position: 'relative',
              background: '#0f172a',
              borderRadius: '10px',
              overflow: 'hidden',
              marginBottom: '1rem',
              minHeight: '260px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#94a3b8',
            }}
          >
            {cameraActive ? (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{
                    width: '100%',
                    maxHeight: '300px',
                    objectFit: 'cover',
                    transform: 'scaleX(-1)',
                    display: 'block',
                  }}
                />
                {!videoReady && (
                  <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(15,23,42,0.7)', color: '#e2e8f0' }}>
                    Menyiapkan stream kamera...
                  </div>
                )}
                {videoReady && (
                  <div
                    style={{
                      position: 'absolute',
                      width: isSpv ? '125px' : '170px',
                      height: isSpv ? '155px' : '210px',
                      border: '2px dashed rgba(34, 211, 238, 0.85)',
                      borderRadius: isSpv ? '10px' : '50%',
                      pointerEvents: 'none',
                    }}
                  />
                )}
              </>
            ) : capturedImage ? (
              <img
                src={capturedImage}
                alt="Hasil tangkapan wajah"
                style={{ width: '100%', maxHeight: '300px', objectFit: 'cover', display: 'block' }}
              />
            ) : (
              <div style={{ textAlign: 'center', padding: '2rem' }}>
                <p style={{ marginBottom: '0.5rem', color: '#e2e8f0', fontWeight: 600 }}>
                  {useAlternative ? 'Mode Prosedur Alternatif Aktif' : 'Kamera belum diaktifkan'}
                </p>
                <small>
                  {useAlternative
                    ? 'Anda dapat langsung melakukan Clock In / Clock Out dengan menyertakan catatan kendala.'
                    : 'Klik "Aktifkan Kamera" di bawah untuk memulai verifikasi dan pencocokan wajah.'}
                </small>
              </div>
            )}
            {isSpv && cameraActive && (
              <>
                <span className="spv-camera-live-label">● LIVE CAMERA</span>
                <span className="spv-camera-device-label">HD &middot; Kamera depan</span>
              </>
            )}
          </div>
          <canvas ref={canvasRef} style={{ display: 'none' }} />

          <div className="attendance-actions" style={{ marginBottom: '1rem' }}>
            {!cameraActive ? (
              <button
                type="button"
                className="btn-primary"
                onClick={startCamera}
                disabled={saving || verifying || (hasClockIn && hasClockOut)}
              >
                {capturedImage ? (isSpv ? 'Ulangi verifikasi' : 'Ulangi Verifikasi Kamera') : 'Aktifkan Kamera'}
              </button>
            ) : (
              <button type="button" className="btn-primary" onClick={captureAndVerifyFace} disabled={!videoReady || verifying}>
                {verifying ? 'Mencocokkan Wajah...' : videoReady ? (isSpv ? 'Verifikasi wajah' : 'Tangkap Wajah & Cocokkan') : 'Menyiapkan Kamera...'}
              </button>
            )}
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                stopCamera();
                setCameraError('');
                setCapturedImage('');
                setFaceSignature('');
                setMatchResult(null);
                setUseAlternative((prev) => !prev);
                setLivenessVerified(false);
              }}
              disabled={saving || verifying || !allowAlternative || (hasClockIn && hasClockOut)}
            >
              {useAlternative ? 'Kembali ke Kamera' : isSpv ? 'Gunakan prosedur alternatif' : 'Prosedur Alternatif (Kendala Kamera)'}
            </button>
          </div>

          {!modelsReady && !useAlternative && (
            <div className="approval-note" style={{ marginBottom: '0.75rem' }}>
              Memuat model AI pengenalan wajah...
            </div>
          )}

          {isSpv && (
            <div className="spv-liveness-row">
              <span className={livenessVerified ? 'verified' : ''}>{livenessVerified ? '✓' : '•'}</span>
              <div>
                <strong>Deteksi keaslian wajah</strong>
                <small>
                  {livenessVerified
                    ? (matchResult?.message || 'Keaslian terverifikasi · liveness siap digunakan')
                    : 'Aktifkan kamera untuk memulai verifikasi'}
                </small>
              </div>
              {livenessVerified && <b>Siap absen</b>}
            </div>
          )}

          {livenessVerified && !isSpv && matchResult && (
            <div className="alert success" style={{ marginBottom: '1rem' }}>
              {matchResult.message || 'Verifikasi wajah & keaslian pengguna (liveness) berhasil.'}
            </div>
          )}

          {!isSpv && (
            <>
              <label className="notes-label" htmlFor="face-notes">Catatan (opsional)</label>
              <textarea
                id="face-notes"
                className="notes-input"
                rows="2"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={useAlternative ? 'Jelaskan kendala kamera / keterangan kehadiran' : 'Contoh: Hadir WFO'}
              />
            </>
          )}

          <div className={`attendance-actions ${isSpv ? 'spv-clock-actions' : ''}`} style={{ marginTop: '1rem' }}>
            <button
              type="button"
              className="btn-primary"
              disabled={loading || saving || verifying || hasClockIn || !readyForSubmit}
              onClick={() => submitClock('in')}
            >
              {hasClockIn ? `Sudah Clock In (${today.clockIn})` : isSpv ? 'Clock In sekarang' : 'Clock In'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={loading || saving || verifying || !hasClockIn || hasClockOut || !readyForSubmit}
              onClick={() => submitClock('out')}
            >
              {hasClockOut ? `Sudah Clock Out (${today.clockOut})` : isSpv ? 'Clock Out sekarang' : 'Clock Out'}
            </button>
          </div>
        </section>

        {isSpv ? (
          <aside className="spv-attendance-side">
            <section className="spv-safe-card">
              <h2>Verifikasi aman, tanpa sentuhan</h2>
              <ol className="spv-attendance-steps">
                <li><b>Posisikan wajah</b><span>Lihat lurus ke kamera, tanpa riasan berlebihan.</span></li>
                <li><b>Kedipkan mata</b><span>Keaslian terdeteksi secara otomatis.</span></li>
                <li><b>Konfirmasi absensi</b><span>Tekan Clock Out untuk mengakhiri.</span></li>
              </ol>
            </section>

            <section className="spv-location-card">
              <div className="spv-location-title"><span>⌖</span> Lokasi sesuai area kantor</div>
              <small>Kantor Pusat &middot; Jakarta Selatan</small>
              <div className="spv-location-footer">
                <b>Dalam radius 50 m</b>
                <span>Akurasi GPS &plusmn;5 m</span>
              </div>
            </section>

            <section className="spv-workspace-card spv-attendance-workspace">
              <h2 className="spv-card-title">Ruang kerja supervisor</h2>
              <p className="spv-card-subtitle">Fokus pada tim, bukan administrasi organisasi.</p>
              <ul className="spv-checklist">
                <li>Pantau kehadiran anggota tim</li>
                <li>Tinjau cuti dan izin pengajuan</li>
                <li>Unduh rekap kehadiran tim</li>
                <li>Data master karyawan dikelola HRD</li>
              </ul>
            </section>
          </aside>
        ) : (
          <aside className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Status Absensi Hari Ini</h2>
                <p className="panel-subtitle">Ringkasan catatan hari ini &amp; status biometrik</p>
              </div>
            </div>
            <div className="detail-grid">
              <div className="detail-item">
                <span>Status</span>
                <strong>{attendanceStatusLabel(today.status)}</strong>
              </div>
              <div className="detail-item">
                <span>Metode</span>
                <strong>{today.method ? today.method.toUpperCase() : '-'}</strong>
              </div>
              <div className="detail-item">
                <span>Clock In</span>
                <strong>{today.clockIn ? `${today.clockIn} WIB` : '-'}</strong>
              </div>
              <div className="detail-item">
                <span>Clock Out</span>
                <strong>{today.clockOut ? `${today.clockOut} WIB` : '-'}</strong>
              </div>
              <div className="detail-item">
                <span>Durasi Berjalan</span>
                <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{liveDuration}</strong>
              </div>
              <div className="detail-item">
                <span>Keterangan Lembur</span>
                <strong>
                  {today.isOvertime
                    ? `Lembur (${today.overtimeMinutes > 0 ? `${today.overtimeMinutes} mnt` : `${today.overtimeSeconds} dtk`})`
                    : today.clockOut
                      ? 'Tidak Lembur'
                      : `Mulai > ${overtimeStart} WIB`}
                </strong>
              </div>
              <div className="detail-item">
                <span>Registrasi Wajah HRD</span>
                <strong>{faceReg.isRegistered ? 'Terdaftar' : 'Belum Terdaftar'}</strong>
              </div>
              <div className="detail-item">
                <span>Skor Kecocokan Terakhir</span>
                <strong>
                  {displayedScore !== null && displayedScore !== undefined
                    ? `${displayedScore}%`
                    : today.clockIn && today.method === 'face' && today.livenessPassed && faceReg.isRegistered
                      ? 'Terverifikasi (≥ 60%)'
                      : '-'}
                </strong>
              </div>
            </div>
            {faceReg.consentAt && (
              <div className="approval-note">
                Data wajah didaftarkan oleh HRD pada {formatDateTime(faceReg.consentAt)}.
              </div>
            )}
            <div className="approval-note">
              Data biometrik tidak disimpan secara terbuka. Jika kamera mengalami kendala, gunakan tombol Prosedur Alternatif.
            </div>
          </aside>
        )}
      </div>

      {earlyModalOpen && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!saving) setEarlyModalOpen(false);
          }}
        >
          <div className="modal-card" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <div className="eyebrow">Konfirmasi Clock Out</div>
                <h2 className="panel-title" style={{ fontSize: '1.1rem' }}>Clock Out Lebih Awal</h2>
                <p className="panel-subtitle">
                  Jam pulang kantor adalah pukul <strong>{workEnd} WIB</strong> (saat ini {getCurrentWibTime()} WIB).
                </p>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Tutup popup"
                disabled={saving}
                onClick={() => setEarlyModalOpen(false)}
              >
                &times;
              </button>
            </div>

            {earlyError && <div className="alert error" style={{ marginBottom: '0.85rem' }}>{earlyError}</div>}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = earlyReason.trim();
                if (!trimmed) {
                  setEarlyError('Alasan pulang lebih awal wajib diisi.');
                  return;
                }
                submitClock('out', trimmed);
              }}
            >
              <label className="notes-label" htmlFor="early-leave-reason">
                Alasan Pulang Lebih Awal (Wajib)
              </label>
              <textarea
                id="early-leave-reason"
                className="notes-input"
                rows="3"
                value={earlyReason}
                onChange={(e) => {
                  setEarlyReason(e.target.value);
                  if (earlyError) setEarlyError('');
                }}
                placeholder="Contoh: Ada keperluan mendadak keluarga / izin berobat ke klinik..."
                required
                autoFocus
              />

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.75rem' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={saving}
                  onClick={() => setEarlyModalOpen(false)}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={saving || !earlyReason.trim()}
                >
                  {saving ? 'Menyimpan...' : 'Konfirmasi & Clock Out'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default FaceAttendance;
