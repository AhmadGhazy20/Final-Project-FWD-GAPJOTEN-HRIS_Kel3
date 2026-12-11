/**
 * Data contoh untuk panel "Detail pengajuan" Portal SPV.
 *
 * Dipakai sebagai fallback saat API backend belum terhubung, sehingga tampilan
 * panel tetap bisa diverifikasi. Struktur field sengaja disamakan dengan response
 * `GET /api/spv/leave-requests` agar mudah diganti dengan data asli.
 */
export const SPV_LEAVE_MOCK = {
  id: 9001,
  employeeId: 3,
  nip: 'EMP003',
  fullName: 'Fadhel Yihua Rafael',
  position: 'Senior Frontend Dev',
  department: 'Engineering',
  leaveType: 'sick',
  startDate: '2026-12-07',
  endDate: '2026-12-08',
  reason: 'pusing banget ini duhh alah',
  hasMedicalCertificate: true,
  status: 'pending',
  approverName: null,
  decisionNotes: null,
  createdAt: '2026-12-07 10:59:00',
  dataUpdatedAt: '2026-12-08 11:00:00',
  isDemo: true,
};

export const SPV_LEAVE_DEMO_ROWS = [
  SPV_LEAVE_MOCK,
  {
    id: 9002,
    employeeId: 6,
    nip: 'EMP006',
    fullName: 'Putri Anggraini',
    position: 'QA Engineer',
    department: 'Engineering',
    leaveType: 'sick',
    startDate: '2026-12-09',
    endDate: '2026-12-10',
    reason: 'Demam tinggi, disarankan istirahat oleh dokter',
    hasMedicalCertificate: true,
    status: 'pending',
    approverName: null,
    decisionNotes: null,
    createdAt: '2026-12-08 08:12:00',
    dataUpdatedAt: '2026-12-08 11:00:00',
    isDemo: true,
  },
  {
    id: 9003,
    employeeId: 4,
    nip: 'EMP004',
    fullName: 'Dewi Lestari',
    position: 'Backend Developer',
    department: 'Engineering',
    leaveType: 'annual',
    startDate: '2026-12-14',
    endDate: '2026-12-15',
    reason: 'Cuti tahunan pribadi',
    hasMedicalCertificate: false,
    status: 'approved',
    approverName: 'Ahmad Ghazy Hibatullah',
    decisionNotes: 'Disetujui sesuai kebijakan cuti tahunan.',
    createdAt: '2026-12-05 14:20:00',
    dataUpdatedAt: '2026-12-08 11:00:00',
    isDemo: true,
  },
];

export const normalizeSpvLeaveRequest = (item = {}) => ({
  ...item,
  nip: item.nip || item.employeeCode || '-',
  fullName: item.fullName || 'Anggota tim',
  position: item.position || 'Anggota tim',
  leaveType: item.leaveType || 'annual',
  status: item.status || 'pending',
  reason: item.reason || '',
  hasMedicalCertificate: Boolean(item.hasMedicalCertificate),
  isDemo: Boolean(item.isDemo),
});
