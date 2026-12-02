import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api.js';

const STORAGE_KEY = 'spv_workspace_prefs';

const SpvSettings = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState({
    workspace: 'PT Gapjoten Teknologi',
    language: 'Bahasa Indonesia',
    timezone: 'Waktu Indonesia Barat',
    security: 'Verifikasi biometrik dan enkripsi aktif.',
  });
  const [savedMessage, setSavedMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let savedPrefs = {};
    try {
      savedPrefs = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
    } catch {
      savedPrefs = {};
    }

    api.getSpvSettings()
      .then((res) => {
        const d = res.data || {};
        setSettings({
          workspace: d.workspace || 'PT Gapjoten Teknologi',
          language: savedPrefs.language || d.language || 'Bahasa Indonesia',
          timezone: savedPrefs.timezone || d.timezone || 'Waktu Indonesia Barat',
          security: d.security || 'Verifikasi biometrik dan enkripsi aktif.',
        });
      })
      .catch((err) => {
        setError(err.message || 'Gagal memuat pengaturan workspace');
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSave = (e) => {
    e.preventDefault();
    setSaving(true);
    setSavedMessage('');
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          language: settings.language,
          timezone: settings.timezone,
          updatedAt: new Date().toISOString(),
        })
      );
      setSavedMessage('Pengaturan workspace berhasil disimpan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page spv-dashboard spv-settings-page">
      <div className="spv-page-header">
        <div>
          <h1 className="spv-page-title">Pengaturan</h1>
          <p className="spv-page-subtitle">Kelola preferensi workspace dan keamanan akun Anda.</p>
        </div>
      </div>

      {error && <div className="alert error">{error}</div>}
      {savedMessage && <div className="alert success">{savedMessage}</div>}

      <section className="spv-card spv-settings-card">
        <h2 className="spv-settings-title">Preferensi workspace</h2>

        {loading ? (
          <p className="panel-note">Memuat preferensi workspace...</p>
        ) : (
          <form onSubmit={handleSave}>
            <div className="spv-settings-list">
              <div className="spv-settings-row">
                <span className="spv-settings-label">Workspace</span>
                <span className="spv-settings-value">{settings.workspace}</span>
              </div>
              <div className="spv-settings-row">
                <span className="spv-settings-label">Bahasa</span>
                <span className="spv-settings-value">{settings.language}</span>
              </div>
              <div className="spv-settings-row">
                <span className="spv-settings-label">Zona waktu</span>
                <span className="spv-settings-value">{settings.timezone}</span>
              </div>
              <div className="spv-settings-row">
                <span className="spv-settings-label">Keamanan</span>
                <span className="spv-settings-value">{settings.security}</span>
              </div>
            </div>

            <div className="spv-settings-actions">
              <button type="submit" className="spv-save-btn" disabled={saving}>
                {saving ? 'Menyimpan...' : 'Simpan pengaturan'}
              </button>
            </div>
          </form>
        )}
      </section>

      <div>
        <Link to="/" className="spv-back-home-btn">
          Kembali ke beranda
        </Link>
      </div>
    </div>
  );
};

export default SpvSettings;
