import React, { useEffect, useRef, useState } from 'react';
import { api } from '../services/api.js';
import { useAuth } from '../hooks/useAuth.js';
import { useLiveDuration } from '../hooks/useLiveDuration.js';
import { extractFaceDescriptor, loadFaceModels } from '../utils/faceSignature.js';
import { attendanceStatusLabel, formatDateTime } from '../utils/formatters.js';
import OfficeGeofenceMap from '../components/common/OfficeGeofenceMap.jsx';

const distanceInMeters = (latitude, longitude, officeLatitude, officeLongitude) => {
  const earthRadius = 6371000;
  const latitudeDelta = ((officeLatitude - latitude) * Math.PI) / 180;
  const longitudeDelta = ((officeLongitude - longitude) * Math.PI) / 180;
  const latitudeOne = (latitude * Math.PI) / 180;
  const latitudeTwo = (officeLatitude * Math.PI) / 180;
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(latitudeOne) * Math.cos(latitudeTwo) * Math.sin(longitudeDelta / 2) ** 2;

  return Math.round(2 * earthRadius * Math.asin(Math.min(1, Math.sqrt(a))));
};

const FaceAttendance = () => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  const [now, setNow] = useState(new Date());
  const [data, setData] = useState(null);
  const [locationMode, setLocationMode] = useState('inside_office');
  const [gpsPosition, setGpsPosition] = useState(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [outsideReason, setOutsideReason] = useState('');
  const [outsideDuration, setOutsideDuration] = useState('');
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
  const [lateReason, setLateReason] = useState('');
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

  const applyGpsPosition = (position) => {
    setGpsPosition({
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      accuracy: position.coords.accuracy,
    });
    setGpsError('');
    setGpsLoading(false);
  };

  const refreshGpsLocation = () => {
    if (!navigator.geolocation) {
      setGpsError('Browser ini tidak mendukung akses lokasi GPS.');
      return;
    }

    setGpsLoading(true);
    setGpsError('');
    navigator.geolocation.getCurrentPosition(
      applyGpsPosition,
      (error) => {
        setGpsLoading(false);
        setGpsError(error.code === error.PERMISSION_DENIED
          ? 'Izin lokasi ditolak. Izinkan akses lokasi di browser lalu coba lagi.'
          : 'Lokasi GPS belum tersedia. Pastikan GPS aktif lalu coba lagi.');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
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
    refreshGpsLocation();
    loadFaceModels()
      .then(() => setModelsReady(true))
      .catch(() => {});
    const timer = setInterval(() => setNow(new Date()), 15000);
    const watchId = navigator.geolocation?.watchPosition(applyGpsPosition, () => {}, {
      enableHighAccuracy: true,
      maximumAge: 15000,
      timeout: 15000,
    });

    return () => {
      clearInterval(timer);
      if (watchId !== undefined) navigator.geolocation?.clearWatch(watchId);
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

    if (locationMode === 'inside_office' && !insideOffice) {
      setFeedback({
        message: '',
        error: currentDistance === null
          ? 'Lokasi GPS wajib diperbarui sebelum absensi di dalam kantor.'
          : `Tidak bisa absen karena Anda berada di luar zona kantor. Jarak Anda ${currentDistance} m dari kantor, batas radius ${officeRadiusMeters} m.`,
      });
      setSaving(false);
      return;
    }

    if (locationMode === 'outside_office' && !outsideDetailsReady) {
      setFeedback({ message: '', error: 'Alasan dan durasi absen di luar kantor wajib diisi.' });
      setSaving(false);
      return;
    }

    if (action === 'in' && isLateClockIn && !lateReason.trim()) {
      setFeedback({ message: '', error: `Alasan keterlambatan wajib diisi karena waktu sudah melewati pukul ${lateDeadline} WIB.` });
      setSaving(false);
      return;
    }

    if (method === 'manual' && !notes.trim()) {
      setFeedback({ message: '', error: 'Alasan kendala kamera wajib diisi saat menggunakan prosedur alternatif.' });
      setSaving(false);
      return;
    }

    if (method === 'face' && (!livenessPassed || !faceSignature)) {
      setFeedback({ message: '', error: 'Silakan aktifkan kamera dan selesaikan pencocokan wajah terlebih dahulu.' });
      setSaving(false);
      return;
    }

    if (action === 'out' && !earlyLeaveReason) {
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
        ...(action === 'in' && lateReason.trim() ? { late_reason: lateReason.trim() } : {}),
        locationMode,
        latitude: gpsPosition?.latitude ?? null,
        longitude: gpsPosition?.longitude ?? null,
        outsideReason: locationMode === 'outside_office' ? outsideReason.trim() : null,
        outsideDuration: locationMode === 'outside_office' ? outsideDuration.trim() : null,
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
      setLateReason('');
      setOutsideReason('');
      setOutsideDuration('');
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
  const officeLocation = data?.officeLocation || 'Jl. Sindangkarsa RT 05/10 No. 100, Kel. Sukamaju Baru, Kec. Tapos, Depok, Jawa Barat';
  const officeLatitude = Number(data?.officeLatitude);
  const officeLongitude = Number(data?.officeLongitude);
  const officeRadiusMeters = Number(data?.officeRadiusMeters || 100);
  const currentDistance = gpsPosition
    && Number.isFinite(officeLatitude)
    && Number.isFinite(officeLongitude)
    ? distanceInMeters(gpsPosition.latitude, gpsPosition.longitude, officeLatitude, officeLongitude)
    : null;
  const insideOffice = currentDistance !== null && currentDistance <= officeRadiusMeters;
  const outsideDetailsReady = outsideReason.trim() !== '' && outsideDuration.trim() !== '';
  const locationReady = locationMode === 'inside_office' ? insideOffice : outsideDetailsReady;
  const { formattedDuration: liveDuration } = useLiveDuration(!isSpv ? today : null);
  const faceReg = data?.faceRegistration || {};
  const allowAlternative = data?.settings?.allowAlternativeAttendance ?? true;
  const lateDeadline = data?.settings?.lateDeadline || '08:00';
  const overtimeStart = data?.settings?.overtimeStart || '18:00';
  const hasClockIn = Boolean(today.clockIn);
  const hasClockOut = Boolean(today.clockOut);
  const displayedScore = matchResult?.score ?? lastMatchScore ?? today.faceMatchScore ?? null;
  const alternativeNotesReady = !useAlternative || notes.trim() !== '';
  const verificationReady = locationMode === 'outside_office'
    ? livenessVerified
    : (useAlternative && alternativeNotesReady) || livenessVerified;
  const currentWibTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  const isLateClockIn = !hasClockIn && currentWibTime > lateDeadline;
  const lateReasonReady = !isLateClockIn || lateReason.trim() !== '';
  const readyForSubmit = verificationReady && locationReady;
  const readyForClockIn = readyForSubmit && lateReasonReady;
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

          {(!isSpv || useAlternative) && (
            <>
              <label className="notes-label" htmlFor="face-notes">
                {useAlternative ? (
                  <>Alasan Kendala Kamera <span style={{ color: '#dc2626' }}>*</span> (Wajib)</>
                ) : (
                  'Catatan (opsional)'
                )}
              </label>
              <textarea
                id="face-notes"
                className="notes-input"
                rows="2"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                required={useAlternative}
                placeholder={useAlternative ? 'Wajib diisi: jelaskan kendala kamera (contoh: kamera laptop rusak / izin kamera diblokir)' : 'Contoh: Hadir WFO'}
              />
              {useAlternative && !notes.trim() && (
                <div className="attendance-location-warning" style={{ marginTop: '0.35rem', marginBottom: '0.75rem' }}>
                  Isi alasan kendala kamera terlebih dahulu untuk mengaktifkan tombol Clock In / Clock Out.
                </div>
              )}
            </>
          )}

          {isLateClockIn && (
            <div style={{ marginBottom: '0.85rem' }}>
              <label className="notes-label" htmlFor="late-reason">
                Alasan Terlambat <span style={{ color: '#dc2626' }}>*</span> (Wajib — Lewat {lateDeadline} WIB)
              </label>
              <textarea
                id="late-reason"
                className="notes-input"
                rows="2"
                value={lateReason}
                onChange={(e) => setLateReason(e.target.value)}
                required
                placeholder="Wajib diisi: jelaskan alasan keterlambatan Anda (contoh: Macet di perjalanan / Hujan deras)"
              />
              {!lateReason.trim() && (
                <div className="attendance-location-warning" style={{ marginTop: '0.35rem' }}>
                  Waktu saat ini ({currentWibTime} WIB) melewati batas masuk {lateDeadline} WIB. Isi alasan keterlambatan untuk mengaktifkan tombol Clock In.
                </div>
              )}
            </div>
          )}

          <section className="attendance-location-panel">
            <div className="attendance-location-header">
              <div>
                <h3>Mode Absensi</h3>
                <p>Lokasi kantor: {officeLocation}</p>
              </div>
              <button type="button" className="btn-secondary gps-refresh-button" onClick={refreshGpsLocation} disabled={gpsLoading}>
                {gpsLoading ? 'Memperbarui...' : 'Perbarui Lokasi GPS'}
              </button>
            </div>

            <div className="attendance-location-options">
              <label className={locationMode === 'inside_office' ? 'selected' : ''}>
                <input
                  type="radio"
                  name="location-mode"
                  value="inside_office"
                  checked={locationMode === 'inside_office'}
                  onChange={() => setLocationMode('inside_office')}
                />
                <span>
                  <strong>Absensi di Dalam Kantor (WFO)</strong>
                  <small>Wajib berada dalam radius geofence kantor.</small>
                </span>
              </label>
              <label className={locationMode === 'outside_office' ? 'selected' : ''}>
                <input
                  type="radio"
                  name="location-mode"
                  value="outside_office"
                  checked={locationMode === 'outside_office'}
                  onChange={() => setLocationMode('outside_office')}
                />
                <span>
                  <strong>Absensi di Luar Kantor (Dinas / WFH)</strong>
                  <small>Isi alasan dan durasi kegiatan di luar kantor.</small>
                </span>
              </label>
            </div>

            <OfficeGeofenceMap
              officeLat={officeLatitude}
              officeLng={officeLongitude}
              radiusMeters={officeRadiusMeters}
              officeLabel={officeLocation}
              userPosition={gpsPosition}
              height={230}
            />

            {gpsError && <div className="attendance-gps-error">{gpsError}</div>}
            <div className={`attendance-gps-status ${locationMode === 'inside_office' && insideOffice ? 'inside' : locationMode === 'inside_office' && currentDistance !== null ? 'outside' : 'unknown'}`}>
              {currentDistance === null
                ? 'Lokasi GPS belum tersedia.'
                : locationMode === 'inside_office' && insideOffice
                  ? `Di dalam zona kantor · jarak ${currentDistance} m`
                  : `Jarak Anda ${currentDistance} m dari kantor · radius ${officeRadiusMeters} m`}
              {gpsPosition?.accuracy ? ` · Akurasi ±${Math.round(gpsPosition.accuracy)} m` : ''}
            </div>

            {locationMode === 'inside_office' && currentDistance !== null && !insideOffice && (
              <div className="attendance-location-warning">
                Tidak bisa absen karena Anda berada di luar zona kantor. Jarak Anda {currentDistance} m dari kantor, batas radius {officeRadiusMeters} m.
              </div>
            )}

            {locationMode === 'outside_office' && (
              <div className="attendance-outside-form">
                <label className="notes-label" htmlFor="outside-reason">Alasan Absen di Luar Kantor</label>
                <textarea
                  id="outside-reason"
                  className="notes-input"
                  rows="2"
                  value={outsideReason}
                  onChange={(e) => setOutsideReason(e.target.value)}
                  placeholder="Contoh: Kunjungan klien / Dinas luar"
                  required
                />
                <label className="notes-label" htmlFor="outside-duration">Durasi di Luar Kantor</label>
                <input
                  id="outside-duration"
                  type="text"
                  className="notes-input"
                  value={outsideDuration}
                  onChange={(e) => setOutsideDuration(e.target.value)}
                  placeholder="Contoh: 3 Jam atau 1 Hari Full"
                  required
                />
              </div>
            )}
          </section>

          <div className={`attendance-actions ${isSpv ? 'spv-clock-actions' : ''}`} style={{ marginTop: '1rem' }}>
            <button
              type="button"
              className="btn-primary"
              disabled={loading || saving || verifying || hasClockIn || !readyForClockIn}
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
              <small>{officeLocation}</small>
              <div className="spv-location-footer">
                <b>Area kantor terdaftar</b>
                <span>Informasi dari Pengaturan HRD</span>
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
            <section className="spv-location-card office-location-card">
              <div className="spv-location-title"><span>⌖</span> Lokasi area kantor</div>
              <small>{officeLocation}</small>
              <div className="spv-location-footer">
                <b>Area kantor terdaftar</b>
                <span>Informasi dari Pengaturan HRD</span>
              </div>
            </section>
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
