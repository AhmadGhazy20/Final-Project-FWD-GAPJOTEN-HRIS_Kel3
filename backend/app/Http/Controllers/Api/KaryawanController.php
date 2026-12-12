<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\AttendanceRuleService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class KaryawanController extends Controller
{
    private const FACE_MATCH_THRESHOLD = 60.0;

    public function __construct(private AttendanceRuleService $attendanceRules)
    {
    }

    public function dashboard(Request $request): JsonResponse
    {
        $employee = $this->karyawanProfile($request);
        if ($employee === null) {
            return $this->missingEmployeeResponse();
        }

        $today = now()->toDateString();
        $monthStart = now()->startOfMonth()->toDateString();
        $yearStart = now()->startOfYear()->toDateString();
        $weekStart = now()->startOfWeek(Carbon::MONDAY);
        $weekEnd = $weekStart->copy()->addDays(4);

        $todayAttendance = DB::table('attendances')
            ->where('employee_id', $employee->id)
            ->where('date', $today)
            ->first();

        $rules = $this->attendanceRules->getRules();

        $monthRows = DB::table('attendances')
            ->where('employee_id', $employee->id)
            ->whereBetween('date', [$monthStart, $today])
            ->get();

        $monthCounts = [];
        $totalLateMinutes = 0;
        $overtimeDays = 0;
        $totalOvertimeSeconds = 0;

        foreach ($monthRows as $row) {
            $st = (string) $row->status;
            $monthCounts[$st] = ($monthCounts[$st] ?? 0) + 1;
            $rowMetrics = $this->attendanceRules->metricsForRow($row, $rules);
            $totalLateMinutes += $rowMetrics['lateMinutes'];
            if ($rowMetrics['isOvertime']) {
                $overtimeDays++;
                $totalOvertimeSeconds += $rowMetrics['overtimeSeconds'];
            }
        }

        $totalOvertimeMinutes = intdiv($totalOvertimeSeconds, 60);
        $lateCount = $monthCounts['late'] ?? 0;
        $discipline = $this->attendanceRules->evaluateDiscipline($lateCount, $totalLateMinutes);

        $approvedAnnualLeaves = DB::table('leave_requests')
            ->where('employee_id', $employee->id)
            ->where('leave_type', 'annual')
            ->where('status', 'approved')
            ->whereDate('start_date', '>=', $yearStart)
            ->get(['start_date', 'end_date']);

        $usedLeaveDays = $approvedAnnualLeaves->sum(function ($row): int {
            return Carbon::parse($row->start_date)->diffInDays(Carbon::parse($row->end_date)) + 1;
        });
        $annualQuota = $this->annualLeaveQuota();
        $remainingLeaveDays = max($annualQuota - $usedLeaveDays, 0);

        $weekRecords = DB::table('attendances')
            ->where('employee_id', $employee->id)
            ->whereBetween('date', [$weekStart->toDateString(), $weekEnd->toDateString()])
            ->get()
            ->keyBy('date');

        $dayNames = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum'];
        $weeklyAttendance = collect(range(0, 4))->map(function (int $offset) use ($weekStart, $weekRecords, $today, $dayNames): array {
            $current = $weekStart->copy()->addDays($offset);
            $dateStr = $current->toDateString();
            $record = $weekRecords->get($dateStr);

            return [
                'dayLabel' => $dayNames[$offset].' '.$current->format('j'),
                'date' => $dateStr,
                'clockIn' => $record?->clock_in ? substr((string) $record->clock_in, 0, 5) : null,
                'clockOut' => $record?->clock_out ? substr((string) $record->clock_out, 0, 5) : null,
                'status' => $record?->status,
                'isToday' => $dateStr === $today,
                'isFuture' => $dateStr > $today,
            ];
        })->values();

        $recentLeaves = DB::table('leave_requests')
            ->leftJoin('users as approvers', 'approvers.id', '=', 'leave_requests.approved_by')
            ->leftJoin('employees as approver_emp', 'approver_emp.id', '=', 'approvers.employee_id')
            ->leftJoin('users as spv_users', 'spv_users.id', '=', 'leave_requests.spv_decided_by')
            ->leftJoin('employees as spv_emp', 'spv_emp.id', '=', 'spv_users.employee_id')
            ->where('leave_requests.employee_id', $employee->id)
            ->orderByDesc('leave_requests.created_at')
            ->limit(4)
            ->select(
                'leave_requests.*',
                'approver_emp.full_name as approver_name',
                'spv_emp.full_name as spv_approver_name'
            )
            ->get()
            ->map(fn ($row) => $this->formatLeave($row))
            ->values();

        $announcements = DB::table('company_announcements')
            ->orderByDesc('published_at')
            ->limit(3)
            ->get()
            ->map(fn ($row) => [
                'id' => (int) $row->id,
                'title' => $row->title,
                'body' => $row->body,
                'publishedAt' => $row->published_at,
            ])
            ->values();

        return response()->json([
            'success' => true,
            'data' => [
                'profile' => $this->formatProfile($employee),
                'todayAttendance' => $this->formatAttendance($todayAttendance),
                'weeklyAttendance' => $weeklyAttendance,
                'attendanceSettings' => $rules,
                'monthlyStats' => [
                    'present' => $monthCounts['present'] ?? 0,
                    'late' => $lateCount,
                    'totalLateMinutes' => $totalLateMinutes,
                    'overtimeDays' => $overtimeDays,
                    'overtimeMinutes' => $totalOvertimeMinutes,
                    'overtimeSeconds' => $totalOvertimeSeconds,
                    'sick' => $monthCounts['sick'] ?? 0,
                    'leave' => $monthCounts['leave'] ?? 0,
                    'absent' => $monthCounts['absent'] ?? 0,
                    'remainingLeaveDays' => $remainingLeaveDays,
                    'discipline' => $discipline,
                ],
                'recentLeaves' => $recentLeaves,
                'announcements' => $announcements,
            ],
        ]);
    }

    public function attendance(Request $request): JsonResponse
    {
        $employee = $this->karyawanProfile($request);
        if ($employee === null) {
            return $this->missingEmployeeResponse();
        }

        $startDate = $request->query('start_date');
        $endDate = $request->query('end_date');

        $today = DB::table('attendances')
            ->where('employee_id', $employee->id)
            ->where('date', now()->toDateString())
            ->first();

        $query = DB::table('attendances')->where('employee_id', $employee->id);
        if ($startDate) {
            $query->whereDate('date', '>=', $startDate);
        }
        if ($endDate) {
            $query->whereDate('date', '<=', $endDate);
        }

        $history = $query->orderByDesc('date')
            ->limit(60)
            ->get()
            ->map(fn ($row) => $this->formatAttendance($row))
            ->values();

        $faceReg = DB::table('face_registrations')
            ->where('employee_id', $employee->id)
            ->where('status', 'active')
            ->first(['consent_at', 'retention_until']);

        $rules = $this->attendanceRules->getRules();
        $office = $this->attendanceRules->getOfficeLocation();

        return response()->json([
            'success' => true,
            'data' => [
                'today' => $this->formatAttendance($today),
                'history' => $history,
                'faceRegistration' => [
                    'isRegistered' => $faceReg !== null,
                    'consentAt' => $faceReg?->consent_at,
                    'retentionUntil' => $faceReg?->retention_until,
                ],
                'officeLocation' => $office['officeLocation'],
                'officeLatitude' => $office['officeLatitude'],
                'officeLongitude' => $office['officeLongitude'],
                'officeRadiusMeters' => $office['officeRadiusMeters'],
                'settings' => [
                    'workStart' => $rules['workStart'],
                    'workEnd' => $rules['workEnd'],
                    'lateToleranceMinutes' => $rules['lateToleranceMinutes'],
                    'lateDeadline' => $rules['lateDeadline'],
                    'overtimeStart' => $rules['overtimeStart'],
                    'allowAlternativeAttendance' => $this->allowAlternativeAttendanceSetting(),
                ],
            ],
        ]);
    }

    public function verifyFace(Request $request): JsonResponse
    {
        $data = $request->validate([
            'face_signature' => ['required', 'string', 'min:12', 'max:20000'],
        ]);

        $employee = $this->karyawanProfile($request);
        if ($employee === null) {
            return $this->missingEmployeeResponse();
        }

        $verification = $this->verifyFaceAgainstRegistration($employee->id, $data['face_signature']);

        if (! $verification['matched']) {
            return response()->json([
                'success' => false,
                'message' => $verification['message'],
                'data' => $verification,
            ], 422);
        }

        if ($verification['score'] !== null) {
            $scorePayload = $this->attendanceRules->metricWritePayload([
                'face_match_score' => $verification['score'],
            ]);
            if (! empty($scorePayload)) {
                DB::table('attendances')
                    ->where('employee_id', $employee->id)
                    ->where('date', now()->toDateString())
                    ->update(array_merge($scorePayload, ['updated_at' => now()]));
            }
        }

        return response()->json([
            'success' => true,
            'message' => $verification['message'],
            'data' => $verification,
        ]);
    }

    public function clockIn(Request $request): JsonResponse
    {
        $this->normalizeLocationInput($request);
        $data = $request->validate([
            'method' => ['sometimes', 'string', 'in:face,manual'],
            'liveness_passed' => ['sometimes', 'boolean'],
            'face_signature' => ['nullable', 'string', 'min:12', 'max:20000'],
            'notes' => ['nullable', 'string', 'max:255'],
            'late_reason' => ['nullable', 'string', 'max:255'],
            'early_leave_reason' => ['nullable', 'string', 'max:255'],
            'location_mode' => ['required', 'string', 'in:inside_office,outside_office'],
            'latitude' => ['nullable', 'numeric', 'between:-90,90'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180'],
            'outside_reason' => ['nullable', 'string', 'max:500'],
            'outside_duration' => ['nullable', 'string', 'max:100'],
        ]);

        $employee = $this->karyawanProfile($request);
        if ($employee === null) {
            return $this->missingEmployeeResponse();
        }

        $method = $data['method'] ?? 'face';
        $livenessPassed = (bool) ($data['liveness_passed'] ?? ($method === 'face'));
        $location = $this->attendanceRules->validateAttendanceLocation($data);

        if (! $location['valid']) {
            return response()->json([
                'success' => false,
                'message' => $location['message'],
            ], 422);
        }

        if ($method === 'manual' && ! $this->allowAlternativeAttendanceSetting()) {
            return response()->json([
                'success' => false,
                'message' => 'Prosedur absensi alternatif sedang dinonaktifkan oleh HRD.',
            ], 422);
        }

        if ($method === 'manual' && trim((string) ($data['notes'] ?? '')) === '') {
            return response()->json([
                'success' => false,
                'message' => 'Alasan kendala kamera wajib diisi saat menggunakan prosedur alternatif.',
            ], 422);
        }

        if ($method === 'face' && ! $livenessPassed) {
            return response()->json([
                'success' => false,
                'message' => 'Verifikasi keaslian wajah (liveness) gagal. Silakan ulangi atau gunakan prosedur alternatif.',
            ], 422);
        }

        $faceVerification = null;
        if ($method === 'face') {
            $faceVerification = $this->verifyFaceAgainstRegistration($employee->id, $data['face_signature'] ?? null);
            if (! $faceVerification['matched']) {
                return response()->json([
                    'success' => false,
                    'message' => $faceVerification['message'],
                    'data' => $faceVerification,
                ], 422);
            }
        }

        $todayDate = now()->toDateString();
        $existing = DB::table('attendances')
            ->where('employee_id', $employee->id)
            ->where('date', $todayDate)
            ->first();

        if ($existing !== null && $existing->clock_in !== null) {
            return response()->json([
                'success' => false,
                'message' => 'Anda sudah melakukan Clock In hari ini.',
            ], 409);
        }

        $now = now();
        $rules = $this->attendanceRules->getRules();
        $clockInEval = $this->attendanceRules->evaluateClockIn($now, $rules);
        $status = $clockInEval['isLate'] ? 'late' : 'present';
        $lateReason = trim((string) ($data['late_reason'] ?? ''));
        $rawNotes = trim((string) ($data['notes'] ?? ''));

        if ($clockInEval['isLate'] && $lateReason === '' && $rawNotes === '') {
            return response()->json([
                'success' => false,
                'message' => 'Alasan keterlambatan wajib diisi karena Clock In melewati batas jam masuk (' . $rules['lateDeadline'] . ' WIB).',
            ], 422);
        }

        $noteParts = [];
        if ($rawNotes !== '') {
            $noteParts[] = $rawNotes;
        } elseif ($method === 'manual') {
            $noteParts[] = 'Absensi alternatif tanpa kamera';
        }
        if ($clockInEval['isLate'] && $lateReason !== '') {
            $noteParts[] = 'Alasan terlambat: ' . $lateReason;
        }
        $notes = count($noteParts) > 0 ? mb_substr(implode(' | ', $noteParts), 0, 255) : null;
        $metricPayload = $this->attendanceRules->metricWritePayload([
            'late_minutes' => $clockInEval['lateMinutes'],
            'overtime_minutes' => 0,
            'face_match_score' => $faceVerification['score'] ?? null,
        ]);

        if ($existing === null) {
            DB::table('attendances')->insert(array_merge([
                'employee_id' => $employee->id,
                'date' => $todayDate,
                'clock_in' => $now->format('H:i:s'),
                'status' => $status,
                'method' => $method,
                'liveness_passed' => $livenessPassed ? 1 : 0,
                'notes' => $notes,
                'created_at' => $now,
                'updated_at' => $now,
            ], $metricPayload, $this->locationWritePayload($location)));
        } else {
            DB::table('attendances')->where('id', $existing->id)->update(array_merge([
                'clock_in' => $now->format('H:i:s'),
                'status' => $status,
                'method' => $method,
                'liveness_passed' => $livenessPassed ? 1 : 0,
                'notes' => $notes,
                'updated_at' => $now,
            ], $metricPayload, $this->locationWritePayload($location)));
        }

        $saved = DB::table('attendances')
            ->where('employee_id', $employee->id)
            ->where('date', $todayDate)
            ->first();

        return response()->json([
            'success' => true,
            'message' => 'Clock In berhasil dicatat oleh server.',
            'data' => array_merge($this->formatAttendance($saved), [
                'faceMatchScore' => $faceVerification['score'] ?? null,
            ]),
        ], 201);
    }

    public function clockOut(Request $request): JsonResponse
    {
        $this->normalizeLocationInput($request);
        $data = $request->validate([
            'method' => ['sometimes', 'string', 'in:face,manual'],
            'liveness_passed' => ['sometimes', 'boolean'],
            'face_signature' => ['nullable', 'string', 'min:12', 'max:20000'],
            'notes' => ['nullable', 'string', 'max:255'],
            'late_reason' => ['nullable', 'string', 'max:255'],
            'early_leave_reason' => ['nullable', 'string', 'max:255'],
            'location_mode' => ['required', 'string', 'in:inside_office,outside_office'],
            'latitude' => ['nullable', 'numeric', 'between:-90,90'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180'],
            'outside_reason' => ['nullable', 'string', 'max:500'],
            'outside_duration' => ['nullable', 'string', 'max:100'],
        ]);

        $employee = $this->karyawanProfile($request);
        if ($employee === null) {
            return $this->missingEmployeeResponse();
        }

        $method = $data['method'] ?? 'face';
        $livenessPassed = (bool) ($data['liveness_passed'] ?? ($method === 'face'));
        $location = $this->attendanceRules->validateAttendanceLocation($data);

        if (! $location['valid']) {
            return response()->json([
                'success' => false,
                'message' => $location['message'],
            ], 422);
        }

        if ($method === 'manual' && ! $this->allowAlternativeAttendanceSetting()) {
            return response()->json([
                'success' => false,
                'message' => 'Prosedur absensi alternatif sedang dinonaktifkan oleh HRD.',
            ], 422);
        }

        if ($method === 'manual' && trim((string) ($data['notes'] ?? '')) === '') {
            return response()->json([
                'success' => false,
                'message' => 'Alasan kendala kamera wajib diisi saat menggunakan prosedur alternatif.',
            ], 422);
        }

        if ($method === 'face' && ! $livenessPassed) {
            return response()->json([
                'success' => false,
                'message' => 'Verifikasi keaslian wajah (liveness) gagal untuk Clock Out.',
            ], 422);
        }

        $faceVerification = null;
        if ($method === 'face') {
            $faceVerification = $this->verifyFaceAgainstRegistration($employee->id, $data['face_signature'] ?? null);
            if (! $faceVerification['matched']) {
                return response()->json([
                    'success' => false,
                    'message' => $faceVerification['message'],
                    'data' => $faceVerification,
                ], 422);
            }
        }

        $todayDate = now()->toDateString();
        $existing = DB::table('attendances')
            ->where('employee_id', $employee->id)
            ->where('date', $todayDate)
            ->first();

        if ($existing === null || $existing->clock_in === null) {
            return response()->json([
                'success' => false,
                'message' => 'Anda belum melakukan Clock In hari ini.',
            ], 409);
        }

        if ($existing->clock_out !== null) {
            return response()->json([
                'success' => false,
                'message' => 'Anda sudah melakukan Clock Out hari ini.',
            ], 409);
        }

        $now = now();
        $rules = $this->attendanceRules->getRules();
        $clockOutEval = $this->attendanceRules->evaluateClockOut($now, $rules);
        $earlyReason = trim((string) ($data['early_leave_reason'] ?? ''));
        if ($clockOutEval['isEarly'] && $earlyReason === '') {
            return response()->json([
                'success' => false,
                'message' => 'Alasan pulang lebih awal wajib diisi karena Clock Out dilakukan sebelum pukul '.$rules['workEnd'].' WIB.',
            ], 422);
        }
        $noteParts = array_filter([
            $data['notes'] ?? $existing->notes,
            $clockOutEval['isEarly'] && $earlyReason !== ''
                ? 'Pulang lebih awal ('.$now->format('H:i').' WIB): '.$earlyReason
                : null,
            $clockOutEval['isOvertime'] ? 'Lembur '.intdiv($clockOutEval['overtimeMinutes'], 60).'j '.($clockOutEval['overtimeMinutes'] % 60).'m' : null,
        ]);
        $metricFields = [
            'overtime_minutes' => $clockOutEval['overtimeMinutes'],
        ];
        if (($faceVerification['score'] ?? null) !== null) {
            $metricFields['face_match_score'] = $faceVerification['score'];
        }
        $metricPayload = $this->attendanceRules->metricWritePayload($metricFields);

        DB::table('attendances')->where('id', $existing->id)->update(array_merge([
            'clock_out' => $now->format('H:i:s'),
            'notes' => empty($noteParts) ? null : implode(' | ', array_unique($noteParts)),
            'updated_at' => $now,
        ], $metricPayload, $this->locationWritePayload($location)));

        $saved = DB::table('attendances')->where('id', $existing->id)->first();

        return response()->json([
            'success' => true,
            'message' => 'Clock Out berhasil dicatat oleh server.',
            'data' => array_merge($this->formatAttendance($saved), [
                'faceMatchScore' => $faceVerification['score'] ?? null,
            ]),
        ]);
    }

    public function leaveRequests(Request $request): JsonResponse
    {
        $employee = $this->karyawanProfile($request);
        if ($employee === null) {
            return $this->missingEmployeeResponse();
        }

        $category = $request->query('category');
        $status = $request->query('status');

        $query = DB::table('leave_requests')
            ->leftJoin('users as approvers', 'approvers.id', '=', 'leave_requests.approved_by')
            ->leftJoin('employees as approver_emp', 'approver_emp.id', '=', 'approvers.employee_id')
            ->leftJoin('users as spv_users', 'spv_users.id', '=', 'leave_requests.spv_decided_by')
            ->leftJoin('employees as spv_emp', 'spv_emp.id', '=', 'spv_users.employee_id')
            ->where('leave_requests.employee_id', $employee->id)
            ->select(
                'leave_requests.*',
                'approver_emp.full_name as approver_name',
                'spv_emp.full_name as spv_approver_name'
            );

        if ($category === 'sakit') {
            $query->where('leave_requests.leave_type', 'sick');
        } elseif ($category === 'cuti') {
            $query->whereIn('leave_requests.leave_type', ['annual', 'maternity', 'unpaid']);
        }

        if (in_array($status, ['pending', 'spv_approved', 'approved', 'rejected'], true)) {
            $query->where('leave_requests.status', $status);
        }

        $rows = $query->orderByDesc('leave_requests.created_at')
            ->get()
            ->map(fn ($row) => $this->formatLeave($row))
            ->values();

        return response()->json([
            'success' => true,
            'data' => $rows,
        ]);
    }

    public function submitLeaveRequest(Request $request): JsonResponse
    {
        $employee = $this->karyawanProfile($request);
        if ($employee === null) {
            return $this->missingEmployeeResponse();
        }

        $data = $request->validate([
            'leave_type' => ['required', 'string', 'in:annual,sick,maternity,unpaid'],
            'start_date' => ['required', 'date'],
            'end_date' => ['required', 'date', 'after_or_equal:start_date'],
            'reason' => ['required', 'string', 'max:500'],
            'medical_certificate' => [
                $request->input('leave_type') === 'sick' ? 'required' : 'nullable',
                'file',
                'mimes:pdf,jpg,jpeg,png',
                'max:2048',
            ],
        ]);

        $certificatePath = null;
        if ($request->hasFile('medical_certificate')) {
            $certificatePath = Storage::disk('public')->putFile('medical-certificates', $request->file('medical_certificate'));
        }

        $now = now();
        $id = (int) DB::table('leave_requests')->insertGetId([
            'employee_id' => $employee->id,
            'leave_type' => $data['leave_type'],
            'start_date' => $data['start_date'],
            'end_date' => $data['end_date'],
            'reason' => $data['reason'],
            'medical_certificate_path' => $certificatePath,
            'status' => 'pending',
            'approved_by' => null,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $saved = DB::table('leave_requests')->where('id', $id)->first();

        return response()->json([
            'success' => true,
            'message' => $data['leave_type'] === 'sick'
                ? 'Pengajuan izin sakit beserta surat dokter berhasil dikirim dan menunggu persetujuan SPV.'
                : 'Pengajuan cuti berhasil dikirim dan menunggu persetujuan SPV.',
            'data' => $this->formatLeave($saved),
        ], 201);
    }

    public function cancelLeaveRequest(Request $request, int $id): JsonResponse
    {
        $employee = $this->karyawanProfile($request);
        if ($employee === null) {
            return $this->missingEmployeeResponse();
        }

        $leave = DB::table('leave_requests')
            ->where('id', $id)
            ->where('employee_id', $employee->id)
            ->first();

        if ($leave === null) {
            return response()->json([
                'success' => false,
                'message' => 'Pengajuan tidak ditemukan.',
            ], 404);
        }

        if ($leave->status !== 'pending') {
            return response()->json([
                'success' => false,
                'message' => 'Hanya pengajuan dengan status Menunggu yang dapat dibatalkan.',
            ], 422);
        }

        if (! empty($leave->medical_certificate_path) && $leave->medical_certificate_path !== 'medical-certificates/sample-surat-dokter.txt') {
            Storage::disk('public')->delete($leave->medical_certificate_path);
        }

        DB::table('leave_requests')->where('id', $id)->delete();

        return response()->json([
            'success' => true,
            'message' => 'Pengajuan berhasil dibatalkan.',
        ]);
    }

    public function profile(Request $request): JsonResponse
    {
        $employee = $this->karyawanProfile($request);
        if ($employee === null) {
            return $this->missingEmployeeResponse();
        }

        return response()->json([
            'success' => true,
            'data' => $this->formatProfile($employee),
        ]);
    }

    public function updateProfile(Request $request): JsonResponse
    {
        $employee = $this->karyawanProfile($request);
        if ($employee === null) {
            return $this->missingEmployeeResponse();
        }

        $data = $request->validate([
            'full_name' => ['required', 'string', 'max:150'],
            'gender' => ['required', 'string', 'in:male,female'],
            'phone' => ['nullable', 'string', 'max:20'],
            'address' => ['nullable', 'string', 'max:500'],
        ]);

        DB::table('employees')->where('id', $employee->id)->update([
            'full_name' => $data['full_name'],
            'gender' => $data['gender'],
            'phone' => $data['phone'] ?? null,
            'address' => $data['address'] ?? null,
            'updated_at' => now(),
        ]);

        $updated = $this->karyawanProfile($request);

        return response()->json([
            'success' => true,
            'message' => 'Profil pribadi berhasil diperbarui.',
            'data' => $this->formatProfile($updated),
        ]);
    }

    private function karyawanProfile(Request $request): ?object
    {
        $authUser = $request->attributes->get('auth_user');
        $userId = is_array($authUser) ? (int) ($authUser['id'] ?? 0) : 0;

        return DB::table('users')
            ->join('employees', 'employees.id', '=', 'users.employee_id')
            ->leftJoin('departments', 'departments.id', '=', 'employees.department_id')
            ->leftJoin('positions', 'positions.id', '=', 'employees.position_id')
            ->where('users.id', $userId)
            ->select(
                'employees.*',
                'users.email',
                'users.role',
                'departments.name as department',
                'positions.name as position'
            )
            ->first();
    }

    private function missingEmployeeResponse(): JsonResponse
    {
        return response()->json([
            'success' => false,
            'message' => 'Data karyawan tidak ditemukan.',
        ], 404);
    }

    private function formatProfile(object $row): array
    {
        return [
            'id' => (int) $row->id,
            'nip' => $row->nip,
            'fullName' => $row->full_name,
            'gender' => $row->gender,
            'email' => $row->email,
            'phone' => $row->phone,
            'address' => $row->address,
            'department' => $row->department,
            'position' => $row->position,
            'joinDate' => $row->join_date,
            'status' => $row->status,
            'role' => $row->role,
        ];
    }

    private function formatAttendance(?object $row): array
    {
        $serverTime = now()->toIso8601String();

        if ($row === null) {
            return [
                'id' => null,
                'date' => now()->toDateString(),
                'clockIn' => null,
                'clockOut' => null,
                'status' => 'not_checked_in',
                'method' => null,
                'livenessPassed' => null,
                'faceMatchScore' => null,
                'notes' => null,
                'locationMode' => null,
                'latitude' => null,
                'longitude' => null,
                'distanceMeters' => null,
                'outsideReason' => null,
                'outsideDuration' => null,
                'elapsedSeconds' => null,
                'elapsedMinutes' => null,
                'isOvertime' => false,
                'overtimeSeconds' => 0,
                'overtimeMinutes' => 0,
                'lateSeconds' => 0,
                'lateMinutes' => 0,
                'serverTime' => $serverTime,
            ];
        }

        $elapsedSeconds = $this->calculateElapsedSeconds($row);
        $rules = $this->attendanceRules->getRules();
        $metrics = $this->attendanceRules->metricsForRow($row, $rules);

        return [
            'id' => (int) $row->id,
            'date' => $row->date,
            'clockIn' => $row->clock_in,
            'clockOut' => $row->clock_out,
            'status' => $row->status,
            'method' => $row->method,
            'livenessPassed' => (bool) $row->liveness_passed,
            'faceMatchScore' => isset($row->face_match_score) && $row->face_match_score !== null
                ? round((float) $row->face_match_score, 1)
                : null,
            'notes' => $row->notes,
            'locationMode' => $row->location_mode ?? null,
            'latitude' => isset($row->latitude) && $row->latitude !== null ? (float) $row->latitude : null,
            'longitude' => isset($row->longitude) && $row->longitude !== null ? (float) $row->longitude : null,
            'distanceMeters' => isset($row->distance_meters) && $row->distance_meters !== null ? (int) $row->distance_meters : null,
            'outsideReason' => $row->outside_reason ?? null,
            'outsideDuration' => $row->outside_duration ?? null,
            'elapsedSeconds' => $elapsedSeconds,
            'elapsedMinutes' => $elapsedSeconds !== null ? intdiv($elapsedSeconds, 60) : null,
            'isOvertime' => $metrics['isOvertime'],
            'overtimeSeconds' => $metrics['overtimeSeconds'],
            'overtimeMinutes' => $metrics['overtimeMinutes'],
            'lateSeconds' => $metrics['lateSeconds'],
            'lateMinutes' => $metrics['lateMinutes'],
            'serverTime' => $serverTime,
        ];
    }

    private function calculateElapsedSeconds(?object $row): ?int
    {
        if ($row === null || $row->clock_in === null) {
            return null;
        }

        $start = Carbon::parse($row->date.' '.$row->clock_in);
        $end = $row->clock_out !== null
            ? Carbon::parse($row->date.' '.$row->clock_out)
            : now();

        return max((int) $start->diffInSeconds($end, false), 0);
    }

    private function formatLeave(object $row): array
    {
        return [
            'id' => (int) $row->id,
            'leaveType' => $row->leave_type,
            'startDate' => $row->start_date,
            'endDate' => $row->end_date,
            'reason' => $row->reason,
            'hasMedicalCertificate' => ! empty($row->medical_certificate_path),
            'status' => $row->status,
            'spvApproverName' => $row->spv_approver_name ?? null,
            'spvDecisionNotes' => $row->spv_decision_notes ?? null,
            'spvDecidedAt' => $row->spv_decided_at ?? null,
            'approverName' => $row->approver_name ?? null,
            'decisionNotes' => $row->decision_notes ?? null,
            'createdAt' => $row->created_at,
        ];
    }

    private function annualLeaveQuota(): int
    {
        $val = DB::table('system_settings')->where('setting_key', 'annual_leave_quota')->value('setting_value');

        return is_numeric($val) ? max((int) $val, 1) : 12;
    }

    private function allowAlternativeAttendanceSetting(): bool
    {
        $val = DB::table('system_settings')->where('setting_key', 'allow_alternative_attendance')->value('setting_value');

        return $val === null || (string) $val === '1';
    }

    private function normalizeLocationInput(Request $request): void
    {
        $request->merge([
            'location_mode' => $request->input('location_mode', $request->input('locationMode', 'inside_office')),
            'outside_reason' => $request->input('outside_reason', $request->input('outsideReason')),
            'outside_duration' => $request->input('outside_duration', $request->input('outsideDuration')),
        ]);
    }

    private function locationWritePayload(array $location): array
    {
        return [
            'location_mode' => $location['locationMode'],
            'latitude' => $location['latitude'],
            'longitude' => $location['longitude'],
            'distance_meters' => $location['distanceMeters'],
            'outside_reason' => $location['outsideReason'],
            'outside_duration' => $location['outsideDuration'],
        ];
    }

    private function verifyFaceAgainstRegistration(int $employeeId, ?string $liveSignature): array
    {
        $registration = DB::table('face_registrations')
            ->where('employee_id', $employeeId)
            ->where('status', 'active')
            ->first();

        if ($registration === null) {
            return [
                'registered' => false,
                'matched' => true,
                'score' => null,
                'threshold' => self::FACE_MATCH_THRESHOLD,
                'message' => 'Wajah belum terdaftar di HRD; verifikasi kamera lokal diterima.',
            ];
        }

        if ($liveSignature === null || trim($liveSignature) === '') {
            return [
                'registered' => true,
                'matched' => false,
                'score' => 0.0,
                'threshold' => self::FACE_MATCH_THRESHOLD,
                'message' => 'Sampel wajah dari kamera diperlukan untuk mencocokkan dengan data Face Registration HRD.',
            ];
        }

        try {
            $payload = json_decode(Crypt::decryptString((string) $registration->biometric_template_enc), true, 512, JSON_THROW_ON_ERROR);
        } catch (\Throwable) {
            return [
                'registered' => true,
                'matched' => false,
                'score' => 0.0,
                'threshold' => self::FACE_MATCH_THRESHOLD,
                'message' => 'Data referensi wajah tidak dapat didekripsi. Hubungi HRD untuk registrasi ulang.',
            ];
        }

        $storedSignature = (string) ($payload['descriptor'] ?? '');
        $comparison = $this->compareFaceSignatures($storedSignature, $liveSignature);

        if (! $comparison['valid']) {
            return [
                'registered' => true,
                'matched' => false,
                'score' => $comparison['score'],
                'threshold' => self::FACE_MATCH_THRESHOLD,
                'message' => $comparison['reason'],
            ];
        }

        $score = $comparison['score'];
        $matched = $score >= self::FACE_MATCH_THRESHOLD;

        return [
            'registered' => true,
            'matched' => $matched,
            'score' => $score,
            'threshold' => self::FACE_MATCH_THRESHOLD,
            'message' => $matched
                ? "Wajah cocok dengan data Face Registration HRD (kecocokan {$score}%)."
                : "Wajah tidak cocok dengan data Face Registration HRD (kecocokan {$score}%, minimal ".self::FACE_MATCH_THRESHOLD.'%). Silakan ulangi atau gunakan prosedur alternatif.',
        ];
    }

    private function compareFaceSignatures(string $storedSignature, string $liveSignature): array
    {
        $parse = static function (string $sig, string $prefix, int $minLen): ?array {
            if (! str_starts_with($sig, $prefix)) {
                return null;
            }
            $raw = substr($sig, strlen($prefix));
            $parts = array_filter(explode(',', $raw), static fn (string $v): bool => $v !== '');
            if (count($parts) < $minLen) {
                return null;
            }

            return array_values(array_map(static fn (string $v): float => (float) $v, $parts));
        };

        $storedIs128 = str_starts_with($storedSignature, 'gapjoten-face-128:');
        $liveIs128 = str_starts_with($liveSignature, 'gapjoten-face-128:');

        if ($storedIs128 && $liveIs128) {
            $storedVec = $parse($storedSignature, 'gapjoten-face-128:', 128);
            $liveVec = $parse($liveSignature, 'gapjoten-face-128:', 128);

            if ($storedVec === null || $liveVec === null || count($storedVec) !== count($liveVec)) {
                return [
                    'valid' => false,
                    'score' => 0.0,
                    'reason' => 'Format descriptor biometrik 128-dimensi tidak valid.',
                ];
            }

            $sumSq = 0.0;
            $n = count($storedVec);
            for ($i = 0; $i < $n; $i++) {
                $diff = $storedVec[$i] - $liveVec[$i];
                $sumSq += $diff * $diff;
            }
            $distance = sqrt($sumSq);

            // Distance <= 0.50 corresponds to score >= 60.0%
            $score = round(max(0.0, min(100.0, (1.0 - ($distance / 1.25)) * 100.0)), 1);

            return [
                'valid' => true,
                'score' => $score,
                'reason' => '',
            ];
        }

        if ($storedIs128 !== $liveIs128) {
            return [
                'valid' => false,
                'score' => 0.0,
                'reason' => 'Data wajah karyawan masih format lama. Minta HRD memperbarui pendaftaran wajah di menu Face Registration terlebih dahulu.',
            ];
        }

        $storedVec = $parse($storedSignature, 'gapjoten-face-v1:', 16);
        $liveVec = $parse($liveSignature, 'gapjoten-face-v1:', 16);

        if ($storedVec === null || $liveVec === null || count($storedVec) !== count($liveVec)) {
            return [
                'valid' => false,
                'score' => 0.0,
                'reason' => 'Format data biometrik wajah tidak sesuai.',
            ];
        }

        $n = count($liveVec);
        $meanA = array_sum($storedVec) / $n;
        $meanB = array_sum($liveVec) / $n;

        $varA = 0.0;
        $varB = 0.0;
        $cov = 0.0;
        $absDiff = 0.0;

        for ($i = 0; $i < $n; $i++) {
            $da = $storedVec[$i] - $meanA;
            $db = $liveVec[$i] - $meanB;
            $cov += $da * $db;
            $varA += $da * $da;
            $varB += $db * $db;
            $absDiff += abs($storedVec[$i] - $liveVec[$i]);
        }

        $stdB = sqrt($varB / $n);
        if ($stdB < 3.5) {
            return [
                'valid' => false,
                'score' => 0.0,
                'reason' => 'Wajah tidak terdeteksi jelas di kamera (gambar terlalu gelap atau datar).',
            ];
        }

        $denom = sqrt($varA * $varB);
        $pearson = $denom > 0.0 ? ($cov / $denom) : 0.0;
        $mad = $absDiff / $n;

        $corrScore = max(0.0, $pearson) * 100.0;
        $madScore = max(0.0, 1.0 - ($mad / 128.0)) * 100.0;
        $score = round((0.7 * $corrScore) + (0.3 * $madScore), 1);

        return [
            'valid' => true,
            'score' => $score,
            'reason' => '',
        ];
    }
}
