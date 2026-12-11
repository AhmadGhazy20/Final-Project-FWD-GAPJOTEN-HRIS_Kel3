import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../services/api.js';
import SpvOverview from '../components/spv/SpvOverview.jsx';

const SpvTeam = () => {
  const [searchParams] = useSearchParams();
  const searchQuery = searchParams.get('search') || '';
  const [loading, setLoading] = useState(true);
  const [dashboardData, setDashboardData] = useState(null);
  const [allAttendanceRows, setAllAttendanceRows] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchTeamView = async () => {
      try {
        const [dashRes, todayRes] = await Promise.all([
          api.getSpvDashboard(),
          api.getSpvAttendanceToday(),
        ]);
        setDashboardData(dashRes.data || null);
        setAllAttendanceRows(todayRes.data?.rows || todayRes.data || []);
      } catch (err) {
        setError(err.message || 'Gagal memuat data anggota tim');
      } finally {
        setLoading(false);
      }
    };

    fetchTeamView();
  }, []);

  if (loading) {
    return <div className="page"><p className="panel-note">Memuat anggota tim...</p></div>;
  }

  if (error) {
    return <div className="page"><div className="alert error">{error}</div></div>;
  }

  const department = dashboardData?.spv?.department;

  return (
    <SpvOverview
      data={dashboardData}
      title="Anggota tim"
      subtitle={`Pantau status kehadiran anggota tim${department ? ` ${department}` : ' Anda'}.`}
      showAvailability={false}
      inlineKpiFilter
      attendanceRows={allAttendanceRows}
      searchQuery={searchQuery}
      recapLinkTo="/riwayat-kehadiran"
    />
  );
};

export default SpvTeam;
