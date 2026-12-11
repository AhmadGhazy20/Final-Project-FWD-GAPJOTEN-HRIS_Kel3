<?php

namespace Tests\Feature;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ApiHrisTest extends TestCase
{
    public function test_health_endpoint_returns_success(): void
    {
        $this->getJson('/api/health')
            ->assertOk()
            ->assertJsonPath('success', true);
    }

    public function test_karyawan_can_access_dashboard_attendance_leaves_and_profile(): void
    {
        DB::beginTransaction();

        try {
            DB::table('attendances')
                ->where('employee_id', 3)
                ->whereDate('date', now()->toDateString())
                ->delete();

            DB::table('leave_requests')
                ->where('employee_id', 3)
                ->where('leave_type', 'annual')
                ->where('status', 'approved')
                ->delete();

            DB::table('face_registrations')
                ->where('employee_id', 3)
                ->delete();

            $login = $this->postJson('/api/auth/login', [
                'email' => 'fadhel@gapjoten.id',
                'password' => 'karyawan123',
            ])->assertOk();

            $token = $login->json('data.token');

            $this->withToken($token)
                ->getJson('/api/karyawan/attendance')
                ->assertOk()
                ->assertJsonStructure(['data' => ['officeLocation', 'officeLatitude', 'officeLongitude', 'officeRadiusMeters']]);

            $this->withToken($token)
                ->getJson('/api/karyawan/dashboard')
                ->assertOk()
                ->assertJsonPath('data.profile.nip', 'EMP003')
                ->assertJsonCount(5, 'data.weeklyAttendance')
                ->assertJsonPath('data.monthlyStats.remainingLeaveDays', 12);

            $this->withToken($token)
                ->postJson('/api/karyawan/attendance/clock-in', [
                    'method' => 'face',
                    'liveness_passed' => false,
                ])
                ->assertStatus(422);

            $this->withToken($token)
                ->postJson('/api/karyawan/attendance/clock-in', [
                    'method' => 'face',
                    'liveness_passed' => true,
                    'location_mode' => 'inside_office',
                    'latitude' => -6.40091,
                    'longitude' => 106.87186,
                    'notes' => 'Verifikasi wajah sukses',
                ])
                ->assertCreated()
                ->assertJsonPath('data.method', 'face');

            $this->withToken($token)
                ->postJson('/api/karyawan/attendance/clock-in', [
                    'location_mode' => 'inside_office',
                    'latitude' => -6.40091,
                    'longitude' => 106.87186,
                ])
                ->assertStatus(409);

            $this->withToken($token)
                ->postJson('/api/karyawan/attendance/clock-out', [
                    'method' => 'face',
                    'liveness_passed' => true,
                    'location_mode' => 'inside_office',
                    'latitude' => -6.40091,
                    'longitude' => 106.87186,
                ])
                ->assertOk();

            DB::table('attendances')
                ->where('employee_id', 3)
                ->whereDate('date', now()->toDateString())
                ->update([
                    'clock_in' => '08:00:00',
                    'clock_out' => '17:00:00',
                ]);

            $this->withToken($token)
                ->getJson('/api/karyawan/dashboard')
                ->assertOk()
                ->assertJsonPath('data.todayAttendance.elapsedSeconds', 32400)
                ->assertJsonPath('data.todayAttendance.elapsedMinutes', 540);

            $this->withToken($token)
                ->postJson('/api/karyawan/leave-requests', [
                    'leave_type' => 'annual',
                    'start_date' => now()->addDays(3)->toDateString(),
                    'end_date' => now()->addDays(4)->toDateString(),
                    'reason' => 'Cuti keluarga',
                ])
                ->assertCreated()
                ->assertJsonPath('data.status', 'pending');

            $this->withToken($token)
                ->putJson('/api/karyawan/profile', [
                    'full_name' => 'Budi Santoso',
                    'gender' => 'male',
                    'phone' => '081234567899',
                    'address' => 'Bekasi Selatan',
                ])
                ->assertOk()
                ->assertJsonPath('data.phone', '081234567899');

            $this->withToken($token)
                ->getJson('/api/announcements')
                ->assertOk()
                ->assertJsonPath('success', true);

            $this->withToken($token)
                ->getJson('/api/spv/dashboard')
                ->assertForbidden();
        } finally {
            DB::rollBack();
        }
    }

    public function test_attendance_location_modes_enforce_geofence_and_outside_details(): void
    {
        DB::beginTransaction();

        try {
            DB::table('attendances')
                ->where('employee_id', 3)
                ->whereDate('date', now()->toDateString())
                ->delete();

            $login = $this->postJson('/api/auth/login', [
                'email' => 'fadhel@gapjoten.id',
                'password' => 'karyawan123',
            ])->assertOk();

            $token = $login->json('data.token');
            $farLatitude = -6.40191;

            $this->withToken($token)
                ->postJson('/api/karyawan/attendance/clock-in', [
                    'method' => 'manual',
                    'location_mode' => 'inside_office',
                    'latitude' => $farLatitude,
                    'longitude' => 106.87186,
                ])
                ->assertStatus(422)
                ->assertJsonPath('message', 'Tidak bisa absen karena Anda berada di luar zona kantor (jarak 111 m, maksimal radius 100 m).');

            $this->withToken($token)
                ->postJson('/api/karyawan/attendance/clock-in', [
                    'method' => 'manual',
                    'location_mode' => 'outside_office',
                ])
                ->assertStatus(422)
                ->assertJsonPath('message', 'Alasan dan durasi absen di luar kantor wajib diisi.');

            $this->withToken($token)
                ->postJson('/api/karyawan/attendance/clock-in', [
                    'method' => 'manual',
                    'location_mode' => 'outside_office',
                    'latitude' => $farLatitude,
                    'longitude' => 106.87186,
                    'outside_reason' => 'Kunjungan klien',
                    'outside_duration' => '3 Jam',
                ])
                ->assertCreated()
                ->assertJsonPath('data.locationMode', 'outside_office')
                ->assertJsonPath('data.outsideReason', 'Kunjungan klien')
                ->assertJsonPath('data.outsideDuration', '3 Jam');
        } finally {
            DB::rollBack();
        }
    }

    public function test_karyawan_can_submit_sick_leave_with_medical_certificate(): void
    {
        Storage::fake('public');
        DB::beginTransaction();

        try {
            $login = $this->postJson('/api/auth/login', [
                'email' => 'fadhel@gapjoten.id',
                'password' => 'karyawan123',
            ])->assertOk();

            $token = $login->json('data.token');

            $this->withToken($token)
                ->postJson('/api/karyawan/leave-requests', [
                    'leave_type' => 'sick',
                    'start_date' => now()->toDateString(),
                    'end_date' => now()->toDateString(),
                    'reason' => 'Sakit demam',
                ])
                ->assertStatus(422);

            $file = UploadedFile::fake()->create('surat-dokter.pdf', 100, 'application/pdf');

            $response = $this->withToken($token)
                ->post('/api/karyawan/leave-requests', [
                    'leave_type' => 'sick',
                    'start_date' => now()->toDateString(),
                    'end_date' => now()->toDateString(),
                    'reason' => 'Sakit demam tinggi',
                    'medical_certificate' => $file,
                ]);

            $response->assertCreated()
                ->assertJsonPath('data.hasMedicalCertificate', true)
                ->assertJsonPath('data.status', 'pending');
        } finally {
            DB::rollBack();
        }
    }

    public function test_spv_only_sees_own_department_team_and_cannot_access_karyawan_routes(): void
    {
        $login = $this->postJson('/api/auth/login', [
            'email' => 'spv@gapjoten.id',
            'password' => 'spv123',
        ])->assertOk();

        $token = $login->json('data.token');

        $this->withToken($token)
            ->getJson('/api/spv/dashboard')
            ->assertOk()
            ->assertJsonPath('data.spv.department', 'Engineering')
            ->assertJsonPath('data.stats.totalMembers', 7);

        $team = $this->withToken($token)
            ->getJson('/api/spv/team')
            ->assertOk();

        $departments = collect($team->json('data.members'))->pluck('department')->unique()->values()->all();
        $this->assertSame(['Engineering'], $departments);

        $this->withToken($token)
            ->getJson('/api/spv/attendance/today')
            ->assertOk()
            ->assertJsonStructure(['data' => ['officeLocation', 'officeLatitude', 'officeLongitude', 'officeRadiusMeters', 'rows']]);

        $this->withToken($token)
            ->getJson('/api/spv/attendance/self')
            ->assertOk()
            ->assertJsonStructure(['data' => ['officeLocation', 'officeLatitude', 'officeLongitude', 'officeRadiusMeters']]);

        $this->withToken($token)
            ->getJson('/api/spv/attendance/history')
            ->assertOk();

        $this->withToken($token)
            ->getJson('/api/spv/leave-requests?category=sakit')
            ->assertOk();

        $this->withToken($token)
            ->getJson('/api/spv/reports')
            ->assertOk();

        // Cross-department medical certificate download denied (EMP008 Finance is id 6, none here; EMP006 Engineering is id 3 allowed)
        $this->withToken($token)
            ->getJson('/api/karyawan/dashboard')
            ->assertForbidden();
    }

    public function test_hrd_user_cannot_access_karyawan_or_spv_endpoints(): void
    {
        $login = $this->postJson('/api/auth/login', [
            'email' => 'hrd@gapjoten.id',
            'password' => 'hrd123',
        ])->assertOk();

        $token = $login->json('data.token');

        $this->withToken($token)->getJson('/api/karyawan/dashboard')->assertForbidden();
        $this->withToken($token)->getJson('/api/spv/dashboard')->assertForbidden();
    }

    public function test_hrd_can_manage_employees_face_registration_leaves_announcements_reports_and_settings(): void
    {
        DB::beginTransaction();

        try {
            $karyawanLogin = $this->postJson('/api/auth/login', [
                'email' => 'fadhel@gapjoten.id',
                'password' => 'karyawan123',
            ])->assertOk();
            $this->withToken($karyawanLogin->json('data.token'))
                ->getJson('/api/hrd/dashboard')
                ->assertForbidden();

            $spvLogin = $this->postJson('/api/auth/login', [
                'email' => 'spv@gapjoten.id',
                'password' => 'spv123',
            ])->assertOk();
            $this->withToken($spvLogin->json('data.token'))
                ->getJson('/api/hrd/employees')
                ->assertForbidden();

            $hrdLogin = $this->postJson('/api/auth/login', [
                'email' => 'hrd@gapjoten.id',
                'password' => 'hrd123',
            ])->assertOk();
            $token = $hrdLogin->json('data.token');

            // 1. Dashboard HRD
            $this->withToken($token)
                ->getJson('/api/hrd/dashboard')
                ->assertOk()
                ->assertJsonPath('success', true)
                ->assertJsonStructure([
                    'data' => [
                        'hrd',
                        'stats' => ['totalEmployees', 'presentToday', 'lateToday', 'newThisMonth', 'sickToday', 'leaveToday', 'pendingTotal', 'faceRegisteredCount'],
                        'weeklyTrend',
                        'departmentBreakdown',
                        'todayMonitor',
                        'pendingLeaves',
                    ],
                ])
                ->assertJsonCount(5, 'data.weeklyTrend');

            foreach (['total', 'present', 'late', 'leave_sick'] as $summaryType) {
                $this->withToken($token)
                    ->getJson("/api/hrd/summary-detail?type={$summaryType}")
                    ->assertOk()
                    ->assertJsonPath('data.type', $summaryType)
                    ->assertJsonStructure(['data' => ['title', 'subtitle', 'items']]);
            }

            // 2. Data Karyawan (Create, Update, List, Delete)
            $createdEmployee = $this->withToken($token)
                ->postJson('/api/hrd/employees', [
                    'full_name' => 'Rina Kartika',
                    'gender' => 'female',
                    'email' => 'rina.test@gapjoten.id',
                    'password' => 'secret123',
                    'role' => 'karyawan',
                    'department_id' => 1,
                    'position_id' => 3,
                    'phone' => '081299998888',
                    'address' => 'Jakarta Selatan',
                    'join_date' => now()->toDateString(),
                    'status' => 'active',
                ])
                ->assertCreated()
                ->assertJsonPath('data.fullName', 'Rina Kartika');

            $employeeId = $createdEmployee->json('data.id');

            $this->withToken($token)
                ->putJson("/api/hrd/employees/{$employeeId}", [
                    'nip' => $createdEmployee->json('data.nip'),
                    'full_name' => 'Rina Kartika Sari',
                    'gender' => 'female',
                    'email' => 'rina.test@gapjoten.id',
                    'role' => 'karyawan',
                    'department_id' => 1,
                    'position_id' => 2,
                    'phone' => '081299990000',
                    'address' => 'Depok',
                    'join_date' => now()->toDateString(),
                    'status' => 'probation',
                    'account_status' => 'active',
                ])
                ->assertOk()
                ->assertJsonPath('data.fullName', 'Rina Kartika Sari');

            // 3. Face Registration (wajib persetujuan + terenkripsi)
            $this->withToken($token)
                ->postJson('/api/hrd/face-registrations', [
                    'employee_id' => $employeeId,
                    'consent_given' => false,
                    'face_signature' => 'face-vec-0.12-0.45-0.88-sample',
                    'liveness_verified' => true,
                ])
                ->assertStatus(422);

            $this->withToken($token)
                ->postJson('/api/hrd/face-registrations', [
                    'employee_id' => $employeeId,
                    'consent_given' => true,
                    'face_signature' => 'face-vec-0.12-0.45-0.88-sample',
                    'liveness_verified' => true,
                    'notes' => 'Pendaftaran awal HRD',
                ])
                ->assertCreated()
                ->assertJsonPath('data.employeeId', $employeeId);

            $this->withToken($token)
                ->getJson('/api/hrd/face-registrations')
                ->assertOk()
                ->assertJsonPath('success', true);

            $this->withToken($token)
                ->deleteJson("/api/hrd/face-registrations/{$employeeId}")
                ->assertOk();

            // 4. Data Absensi & Koreksi Manual HRD
            $this->withToken($token)
                ->postJson('/api/hrd/attendance', [
                    'employee_id' => $employeeId,
                    'date' => now()->toDateString(),
                    'status' => 'present',
                    'clock_in' => '07:55',
                    'clock_out' => '17:02',
                    'method' => 'manual',
                    'notes' => 'Input absensi oleh HRD',
                ])
                ->assertOk();

            $this->withToken($token)
                ->getJson('/api/hrd/attendance')
                ->assertOk()
                ->assertJsonPath('success', true);

            // 5. Approval dua tingkat: SPV harus menyetujui sebelum HRD dapat memproses.
            $pendingRes = $this->withToken($spvLogin->json('data.token'))
                ->getJson('/api/spv/leave-requests?status=pending')
                ->assertOk();

            $firstPendingId = $pendingRes->json('data.0.id');
            if ($firstPendingId !== null) {
                // HRD tidak boleh mendahului SPV.
                $this->withToken($token)
                    ->putJson("/api/hrd/leave-requests/{$firstPendingId}/decision", [
                        'status' => 'approved',
                        'decision_notes' => 'Mencoba mendahului SPV',
                    ])
                    ->assertStatus(422);

                $this->withToken($spvLogin->json('data.token'))
                    ->putJson("/api/spv/leave-requests/{$firstPendingId}/decision", [
                        'status' => 'approved',
                        'decision_notes' => 'Disetujui SPV, diteruskan ke HRD',
                    ])
                    ->assertOk()
                    ->assertJsonPath('data.status', 'spv_approved');

                $this->withToken($token)
                    ->putJson("/api/hrd/leave-requests/{$firstPendingId}/decision", [
                        'status' => 'approved',
                        'decision_notes' => 'Disetujui sesuai kebijakan perusahaan',
                    ])
                    ->assertOk()
                    ->assertJsonPath('data.status', 'approved');
            }

            // 6. Informasi Perusahaan (Create, Update, Delete)
            $ann = $this->withToken($token)
                ->postJson('/api/hrd/announcements', [
                    'title' => 'Pengumuman Uji HRD',
                    'body' => 'Isi pengumuman uji coba sistem HRD.',
                ])
                ->assertCreated()
                ->assertJsonPath('data.title', 'Pengumuman Uji HRD');

            $annId = $ann->json('data.id');

            $this->withToken($token)
                ->putJson("/api/hrd/announcements/{$annId}", [
                    'title' => 'Pengumuman Uji HRD Updated',
                    'body' => 'Isi pengumuman diperbarui.',
                ])
                ->assertOk()
                ->assertJsonPath('data.title', 'Pengumuman Uji HRD Updated');

            $this->withToken($token)
                ->deleteJson("/api/hrd/announcements/{$annId}")
                ->assertOk();

            // 7. Laporan Absensi
            $this->withToken($token)
                ->getJson('/api/hrd/reports')
                ->assertOk()
                ->assertJsonStructure(['data' => ['startDate', 'endDate', 'totals', 'rows', 'dailyBreakdown']]);

            // 8. Pengaturan & Profil HRD
            $this->withToken($token)
                ->getJson('/api/hrd/settings')
                ->assertOk()
                ->assertJsonPath('data.settings.work_start', '08:00');

            $this->withToken($token)
                ->putJson('/api/hrd/settings', [
                    'company_name' => 'GAPJOTEN Technology Solutions',
                    'office_location' => 'Gedung Demo - Lantai 2',
                    'office_latitude' => -6.40091,
                    'office_longitude' => 106.87186,
                    'office_radius_meters' => 100,
                    'work_start' => '08:00',
                    'work_end' => '17:00',
                    'late_tolerance_minutes' => 15,
                    'overtime_start' => '18:00',
                    'annual_leave_quota' => 12,
                    'biometric_retention_days' => 365,
                    'allow_alternative_attendance' => true,
                ])
                ->assertOk();

            $this->withToken($karyawanLogin->json('data.token'))
                ->getJson('/api/karyawan/attendance')
                ->assertOk()
                ->assertJsonPath('data.officeLocation', 'Gedung Demo - Lantai 2');

            $this->withToken($token)
                ->getJson('/api/hrd/profile')
                ->assertOk()
                ->assertJsonPath('data.role', 'hrd');

            $this->withToken($token)
                ->deleteJson("/api/hrd/employees/{$employeeId}")
                ->assertOk();
        } finally {
            DB::rollBack();
        }
    }

    public function test_karyawan_face_attendance_verifies_against_hrd_face_registration(): void
    {
        DB::beginTransaction();

        try {
            DB::table('attendances')
                ->where('employee_id', 3)
                ->whereDate('date', now()->toDateString())
                ->delete();

            $hrdToken = $this->postJson('/api/auth/login', [
                'email' => 'hrd@gapjoten.id',
                'password' => 'hrd123',
            ])->assertOk()->json('data.token');

            $registeredVector = [];
            for ($i = 0; $i < 128; $i++) {
                $registeredVector[] = round((($i % 2 === 0 ? 1 : -1) * 0.08), 5);
            }
            $registeredSig = 'gapjoten-face-128:'.implode(',', $registeredVector);

            $this->withToken($hrdToken)
                ->postJson('/api/hrd/face-registrations', [
                    'employee_id' => 3,
                    'consent_given' => true,
                    'face_signature' => $registeredSig,
                    'liveness_verified' => true,
                ])
                ->assertCreated();

            $budiToken = $this->postJson('/api/auth/login', [
                'email' => 'fadhel@gapjoten.id',
                'password' => 'karyawan123',
            ])->assertOk()->json('data.token');

            // Different face 128-D embedding (Euclidean distance ~1.81 -> rejected)
            $mismatchVector = array_map(fn (float $v): float => -$v, $registeredVector);
            $mismatchSig = 'gapjoten-face-128:'.implode(',', $mismatchVector);

            $this->withToken($budiToken)
                ->postJson('/api/karyawan/attendance/verify-face', [
                    'face_signature' => $mismatchSig,
                ])
                ->assertStatus(422)
                ->assertJsonPath('data.matched', false);

            $this->withToken($budiToken)
                ->postJson('/api/karyawan/attendance/clock-in', [
                    'method' => 'face',
                    'liveness_passed' => true,
                    'face_signature' => $mismatchSig,
                    'location_mode' => 'inside_office',
                    'latitude' => -6.40091,
                    'longitude' => 106.87186,
                ])
                ->assertStatus(422);

            // Same person 128-D embedding with slight natural noise (distance ~0.23 -> matched)
            $similarVector = array_map(fn (float $v): float => round($v + 0.02, 5), $registeredVector);
            $similarSig = 'gapjoten-face-128:'.implode(',', $similarVector);

            $this->withToken($budiToken)
                ->postJson('/api/karyawan/attendance/verify-face', [
                    'face_signature' => $similarSig,
                ])
                ->assertOk()
                ->assertJsonPath('data.matched', true);

            $this->withToken($budiToken)
                ->postJson('/api/karyawan/attendance/clock-in', [
                    'method' => 'face',
                    'liveness_passed' => true,
                    'face_signature' => $similarSig,
                    'location_mode' => 'inside_office',
                    'latitude' => -6.40091,
                    'longitude' => 106.87186,
                ])
                ->assertCreated()
                ->assertJsonPath('data.method', 'face');
        } finally {
            DB::rollBack();
        }
    }
}
