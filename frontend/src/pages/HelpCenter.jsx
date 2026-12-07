import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';

const HelpCenter = () => {
  const { user } = useAuth();
  const isSpv = user?.role === 'spv';
  const isHrd = user?.role === 'hrd';

  if (isSpv) {
    const cards = [
      {
        title: 'Absensi',
        description: 'Pastikan wajah terlihat jelas dan lokasi berada dalam radius kantor.',
        cta: 'Buka absensi',
        to: '/absensi-saya',
      },
      {
        title: 'Cuti & izin',
        description: 'Ajukan minimal 3 hari kerja sebelumnya. Izin sakit memerlukan surat dokter.',
        cta: 'Buka cuti & izin',
        to: '/pengajuan-cuti-tim',
      },
      {
        title: 'Data dan akses',
        description: 'Hubungi HRD perusahaan Anda untuk bantuan data dan akses.',
        cta: 'Lihat data dan akses',
        to: '/profil',
      },
    ];

    return (
      <div className="page spv-dashboard spv-help-page">
        <div className="spv-page-header">
          <div>
            <h1 className="spv-page-title">Pusat bantuan</h1>
            <p className="spv-page-subtitle">Temukan panduan absensi, cuti, dan akses data.</p>
          </div>
        </div>

        <div className="spv-help-stack">
          {cards.map((card) => (
            <section className="spv-card spv-help-card" key={card.title}>
              <h2 className="spv-help-title">{card.title}</h2>
              <p className="spv-help-desc">{card.description}</p>
              <Link to={card.to} className="spv-help-btn">
                {card.cta} <span aria-hidden="true">&rarr;</span>
              </Link>
            </section>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <div className="eyebrow">Preferensi</div>
          <h1 className="page-title">Pusat bantuan</h1>
          <p className="page-subtitle">Panduan cepat penggunaan GAPJOTEN HRIS sesuai peran akun Anda.</p>
        </div>
      </div>

      <div className="dashboard-grid">
        <section className="panel">
          <div className="workspace-item">
            <span className="workspace-index">01</span>
            <div>
              <strong>
                {isHrd ? 'Kelola Karyawan & Face Registration' : isSpv ? 'Monitoring Tim' : 'Kendala Absensi Wajah'}
              </strong>
              <p>
                {isHrd
                  ? 'Tambahkan karyawan melalui Data Karyawan, lalu rekam referensi wajah dengan persetujuan karyawan di Face Registration.'
                  : isSpv
                    ? 'Gunakan menu Monitoring absensi dan Riwayat kehadiran untuk memantau kedisiplinan anggota divisi Anda.'
                    : 'Jika kamera perangkat mengalami kendala atau izin ditolak, gunakan tombol Prosedur Alternatif di halaman Absensi Wajah.'}
              </p>
              {isHrd ? (
                <Link to="/hrd/face-registration" className="link-button">Buka Face Registration &rarr;</Link>
              ) : (
                !isSpv && <Link to="/absensi-wajah" className="link-button">Buka absensi wajah &rarr;</Link>
              )}
            </div>
          </div>

          <div className="workspace-item">
            <span className="workspace-index">02</span>
            <div>
              <strong>Cuti &amp; Izin Sakit</strong>
              <p>
                {isHrd
                  ? 'Periksa dokumen surat dokter pada menu Izin Sakit dan berikan keputusan Setujui atau Tolak untuk pengajuan menunggu.'
                  : isSpv
                    ? 'SPV memantau pengajuan cuti & izin sakit tim secara read-only; persetujuan dilakukan oleh HRD.'
                    : 'Pengajuan izin sakit wajib melampirkan surat keterangan dokter (PDF/JPG/PNG, maksimal 2 MB).'}
              </p>
              <Link
                to={isHrd ? '/hrd/pengajuan-cuti' : isSpv ? '/pengajuan-cuti-tim' : '/status-pengajuan'}
                className="link-button"
              >
                Lihat cuti &amp; izin &rarr;
              </Link>
            </div>
          </div>

          <div className="workspace-item">
            <span className="workspace-index">03</span>
            <div>
              <strong>{isHrd ? 'Pengumuman, Laporan & Pengaturan' : 'Perubahan Data Pribadi'}</strong>
              <p>
                {isHrd
                  ? 'Terbitkan informasi perusahaan, unduh laporan absensi CSV, dan sesuaikan jam kerja serta akun pengguna di Pengaturan.'
                  : 'Anda dapat memperbarui nama lengkap, jenis kelamin, nomor telepon, dan alamat melalui menu Profil saya.'}
              </p>
              <Link to={isHrd ? '/hrd/pengaturan' : '/profil'} className="link-button">
                {isHrd ? 'Buka pengaturan sistem' : 'Buka profil saya'} &rarr;
              </Link>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Kontak Dukungan HRD</h2>
              <p className="panel-subtitle">Hubungi HRD untuk koreksi absensi atau perubahan data jabatan.</p>
            </div>
          </div>
          <div className="detail-grid">
            <div className="detail-item"><span>Email HRD</span><strong>hrd@gapjoten.id</strong></div>
            <div className="detail-item"><span>Jam Operasional</span><strong>08:00 - 17:00 WIB (Telat &gt; 08:00 &middot; Lembur &gt; 18:00)</strong></div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default HelpCenter;
