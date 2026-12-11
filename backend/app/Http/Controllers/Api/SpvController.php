<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class SpvController extends Controller
{
    public function dashboard(Request $request): JsonResponse
    {
        $spv = $this->spvScope($request);
        if ($spv === null) {
            return $this->missingSpvResponse();
        }

        $today = now()->toDateString();
        $office = $this->officeLocationConfig();
        $officeLocation = $office['officeLocation'];

        $teamMemberIds = $this->teamQuery($spv->department_id)
            ->pluck('employees.id')
            ->map(fn ($id) => (int) $id)
            ->all();
        $totalMembers = count($teamMemberIds);

        $attendanceCounts = DB::table('attendances')
            ->join('employees', 'employees.id', '=', 'attendances.employee_id')
            ->join('users', 'users.employee_id', '=', 'employees.id')
            ->where('employees.department_id', $spv->department_id)
            ->where('users.role', 'karyawan')
            ->where('attendances.date', $today)
            ->selectRaw('attendances.status, COUNT(*) AS total')
            ->groupBy('attendances.status')
            ->pluck('total', 'status')
            ->map(fn ($v) => (int) $v)
            ->all();

        $leaveCounts = DB::table('leave_requests')
            ->join('employees', 'employees.id', '=', 'leave_requests.employee_id')
            ->join('users', 'users.employee_id', '=', 'employees.id')
            ->where('employees.department_id', $spv->department_id)
            ->where('users.role', 'karyawan')
            ->selectRaw('leave_requests.status, COUNT(*) AS total')
            ->groupBy('leave_requests.status')
            ->pluck('total', 'status')
            ->map(fn ($v) => (int) $v)
            ->all();

        $todayTeamAttendance = $this->todayMonitoringQuery($spv->department_id)
            ->get()
            ->map(fn ($row) => $this->formatMonitoringRow($row))
            ->values();

        $pendingLeaves = $this->teamLeaveQuery($spv->department_id)
            ->where('leave_requests.status', 'pending')
            ->orderBy('leave_requests.start_date')
            ->orderByDesc('leave_requests.created_at')
            ->limit(4)
            ->get()
            ->map(fn ($row) => $this->formatLeaveRow($row))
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

        $weeklyPlan = $this->buildWeeklyAvailability($teamMemberIds, $totalMembers);
        $presentCount = ($attendanceCounts['present'] ?? 0) + ($attendanceCounts['late'] ?? 0);

        return response()->json([
            'success' => true,
            'data' => [
                'spv' => [
                    'name' => $spv->full_name,
                    'departmentId' => (int) $spv->department_id,
                    'department' => $spv->department_name,
                    'position' => $spv->position_name,
                ],
                'officeLocation' => $officeLocation,
                'stats' => [
                    'totalMembers' => $totalMembers,
                    'presentToday' => $presentCount,
                    'lateToday' => $attendanceCounts['late'] ?? 0,
                    'sickToday' => $attendanceCounts['sick'] ?? 0,
                    'leaveToday' => $attendanceCounts['leave'] ?? 0,
                    'sickOrLeaveToday' => ($attendanceCounts['sick'] ?? 0) + ($attendanceCounts['leave'] ?? 0),
                    'pendingLeaves' => $leaveCounts['pending'] ?? 0,
                ],
                'attendanceSummary' => [
                    'present' => $attendanceCounts['present'] ?? 0,
                    'late' => $attendanceCounts['late'] ?? 0,
                    'sick' => $attendanceCounts['sick'] ?? 0,
                    'leave' => $attendanceCounts['leave'] ?? 0,
                    'absent' => $attendanceCounts['absent'] ?? 0,
                ],
                'leaveSummary' => [
                    'pending' => $leaveCounts['pending'] ?? 0,
                    'waitingHrd' => $leaveCounts['spv_approved'] ?? 0,
                    'approved' => $leaveCounts['approved'] ?? 0,
                    'rejected' => $leaveCounts['rejected'] ?? 0,
                ],
                'weeklyAvailability' => $weeklyPlan['days'],
                'weekRangeLabel' => $weeklyPlan['rangeLabel'],
                'availabilityNotice' => $weeklyPlan['notice'],
                'todayTeamAttendance' => $todayTeamAttendance,
                'pendingLeaves' => $pendingLeaves,
                'announcements' => $announcements,
            ],
        ]);
    }

    public function team(Request $request): JsonResponse
    {
        $spv = $this->spvScope($request);
        if ($spv === null) {
            return $this->missingSpvResponse();
        }

        $members = $this->teamQuery($spv->department_id)
            ->orderBy('employees.full_name')
            ->get()
            ->map(fn ($row) => [
                'id' => (int) $row->id,
                'nip' => $row->nip,
                'fullName' => $row->full_name,
                'gender' => $row->gender,
                'email' => $row->email,
                'phone' => $row->phone,
                'position' => $row->position,
                'department' => $row->department,
                'joinDate' => $row->join_date,
                'status' => $row->status,
            ])
            ->values();

        return response()->json([
            'success' => true,
            'data' => [
                'department' => $spv->department_name,
                'members' => $members,
            ],
        ]);
    }

    public function attendanceToday(Request $request): JsonResponse
    {
        $spv = $this->spvScope($request);
        if ($spv === null) {
            return $this->missingSpvResponse();
        }

        $office = $this->officeLocationConfig();
        $officeLocation = $office['officeLocation'];

        $rows = $this->todayMonitoringQuery($spv->department_id)
            ->get()
            ->map(fn ($row) => $this->formatMonitoringRow($row))
            ->values();

        return response()->json([
            'success' => true,
            'data' => [
                'officeLocation' => $officeLocation,
                'officeLatitude' => $office['officeLatitude'] ?? null,
                'officeLongitude' => $office['officeLongitude'] ?? null,
                'officeRadiusMeters' => $office['officeRadiusMeters'] ?? null,
                'rows' => $rows,
            ],
        ]);
    }

    public function attendanceHistory(Request $request): JsonResponse
    {
        $spv = $this->spvScope($request);
        if ($spv === null) {
            return $this->missingSpvResponse();
        }

        $startDate = $request->query('start_date');
        $endDate = $request->query('end_date');
        $employeeId = $request->query('employee_id');
        $status = $request->query('status');

        $query = DB::table('attendances')
            ->join('employees', 'employees.id', '=', 'attendances.employee_id')
            ->join('users', 'users.employee_id', '=', 'employees.id')
            ->leftJoin('positions', 'positions.id', '=', 'employees.position_id')
            ->where('employees.department_id', $spv->department_id)
            ->where('users.role', 'karyawan')
            ->select(
                'attendances.id',
                'attendances.employee_id',
                'attendances.date',
                'attendances.clock_in',
                'attendances.clock_out',
                'attendances.status',
                'attendances.method',
                'attendances.liveness_passed',
                'attendances.notes',
                'employees.nip',
                'employees.full_name',
                'positions.name as position'
            );

        if ($startDate) {
            $query->whereDate('attendances.date', '>=', $startDate);
        }
        if ($endDate) {
            $query->whereDate('attendances.date', '<=', $endDate);
        }
        if ($employeeId) {
            $query->where('attendances.employee_id', (int) $employeeId);
        }
        if (in_array($status, ['present', 'late', 'sick', 'leave', 'absent'], true)) {
            $query->where('attendances.status', $status);
        }

        $rows = $query->orderByDesc('attendances.date')
            ->orderBy('employees.full_name')
            ->limit(150)
            ->get()
            ->map(fn ($row) => [
                'id' => (int) $row->id,
                'employeeId' => (int) $row->employee_id,
                'nip' => $row->nip,
                'fullName' => $row->full_name,
                'position' => $row->position,
                'date' => $row->date,
                'clockIn' => $row->clock_in,
                'clockOut' => $row->clock_out,
                'status' => $row->status,
                'method' => $row->method,
                'livenessPassed' => (bool) $row->liveness_passed,
                'notes' => $row->notes,
            ])
            ->values();

        return response()->json([
            'success' => true,
            'data' => $rows,
        ]);
    }

    public function leaveRequests(Request $request): JsonResponse
    {
        $spv = $this->spvScope($request);
        if ($spv === null) {
            return $this->missingSpvResponse();
        }

        $category = $request->query('category');
        $status = $request->query('status');

        $query = $this->teamLeaveQuery($spv->department_id);

        if ($category === 'sakit') {
            $query->where('leave_requests.leave_type', 'sick');
        } elseif ($category === 'cuti') {
            $query->whereIn('leave_requests.leave_type', ['annual', 'maternity', 'unpaid']);
        }

        if (in_array($status, ['pending', 'spv_approved', 'approved', 'rejected'], true)) {
            $query->where('leave_requests.status', $status);
        }

        $rows = $query->orderByRaw("CASE WHEN leave_requests.status = 'pending' THEN 0 ELSE 1 END")
            ->orderByDesc('leave_requests.created_at')
            ->get()
            ->map(fn ($row) => $this->formatLeaveRow($row))
            ->values();

        return response()->json([
            'success' => true,
            'data' => $rows,
        ]);
    }

    public function decideLeaveRequest(Request $request, int $id): JsonResponse
    {
        $spv = $this->spvScope($request);
        if ($spv === null) {
            return $this->missingSpvResponse();
        }

        $data = $request->validate([
            'status' => ['required', 'string', 'in:approved,rejected'],
            'decision_notes' => ['nullable', 'string', 'max:500'],
        ]);

        $leave = DB::table('leave_requests')
            ->join('employees', 'employees.id', '=', 'leave_requests.employee_id')
            ->join('users', 'users.employee_id', '=', 'employees.id')
            ->where('leave_requests.id', $id)
            ->where('employees.department_id', $spv->department_id)
            ->where('users.role', 'karyawan')
            ->select('leave_requests.*')
            ->first();

        if ($leave === null) {
            return response()->json([
                'success' => false,
                'message' => 'Pengajuan cuti/izin tidak ditemukan di divisi Anda.',
            ], 404);
        }

        if ($leave->status !== 'pending') {
            $message = $leave->status === 'spv_approved'
                ? 'Pengajuan sudah disetujui SPV dan sedang menunggu keputusan HRD.'
                : 'Pengajuan sudah diproses dan tidak dapat diubah lagi.';

            return response()->json([
                'success' => false,
                'message' => $message,
            ], 422);
        }

        $now = now();

        DB::transaction(function () use ($id, $data, $request, $now): void {
            DB::table('leave_requests')->where('id', $id)->update([
                'status' => $data['status'] === 'approved' ? 'spv_approved' : 'rejected',
                'spv_decided_by' => $this->authUserId($request),
                'spv_decision_notes' => $data['decision_notes'] ?? null,
                'spv_decided_at' => $now,
                'updated_at' => $now,
            ]);
        });

        $updated = $this->teamLeaveQuery($spv->department_id)
            ->where('leave_requests.id', $id)
            ->first();

        return response()->json([
            'success' => true,
            'message' => $data['status'] === 'approved'
                ? 'Pengajuan berhasil disetujui SPV dan diteruskan ke HRD.'
                : 'Pengajuan berhasil ditolak oleh SPV.',
            'data' => $this->formatLeaveRow($updated),
        ]);
    }

    public function reports(Request $request): JsonResponse
    {
        $spv = $this->spvScope($request);
        if ($spv === null) {
            return $this->missingSpvResponse();
        }

        $startDate = $request->query('start_date', now()->startOfMonth()->toDateString());
        $endDate = $request->query('end_date', now()->toDateString());

        $members = $this->teamQuery($spv->department_id)
            ->orderBy('employees.full_name')
            ->get();

        $records = DB::table('attendances')
            ->join('employees', 'employees.id', '=', 'attendances.employee_id')
            ->where('employees.department_id', $spv->department_id)
            ->whereBetween('attendances.date', [$startDate, $endDate])
            ->select('attendances.employee_id', 'attendances.status', 'attendances.method')
            ->get()
            ->groupBy('employee_id');

        $summary = $members->map(function ($member) use ($records): array {
            $items = $records->get($member->id, collect());

            return [
                'employeeId' => (int) $member->id,
                'nip' => $member->nip,
                'fullName' => $member->full_name,
                'position' => $member->position,
                'totalDays' => $items->count(),
                'present' => $items->where('status', 'present')->count(),
                'late' => $items->where('status', 'late')->count(),
                'sick' => $items->where('status', 'sick')->count(),
                'leave' => $items->where('status', 'leave')->count(),
                'absent' => $items->where('status', 'absent')->count(),
                'faceCount' => $items->where('method', 'face')->count(),
            ];
        })->values();

        return response()->json([
            'success' => true,
            'data' => [
                'department' => $spv->department_name,
                'startDate' => $startDate,
                'endDate' => $endDate,
                'rows' => $summary,
            ],
        ]);
    }

    public function profile(Request $request): JsonResponse
    {
        $spv = $this->spvScope($request);
        if ($spv === null) {
            return $this->missingSpvResponse();
        }

        return response()->json([
            'success' => true,
            'data' => [
                'id' => (int) $spv->id,
                'nip' => $spv->nip,
                'fullName' => $spv->full_name,
                'gender' => $spv->gender,
                'email' => $spv->email,
                'phone' => $spv->phone,
                'address' => $spv->address,
                'department' => $spv->department_name,
                'position' => $spv->position_name,
                'joinDate' => $spv->join_date,
                'status' => $spv->status,
                'role' => $spv->role,
            ],
        ]);
    }

    public function updateProfile(Request $request): JsonResponse
    {
        $spv = $this->spvScope($request);
        if ($spv === null) {
            return $this->missingSpvResponse();
        }

        $data = $request->validate([
            'full_name' => ['required', 'string', 'max:150'],
            'gender' => ['required', 'string', 'in:male,female'],
            'phone' => ['nullable', 'string', 'max:20'],
            'address' => ['nullable', 'string', 'max:500'],
        ]);

        DB::table('employees')->where('id', $spv->id)->update([
            'full_name' => $data['full_name'],
            'gender' => $data['gender'],
            'phone' => $data['phone'] ?? null,
            'address' => $data['address'] ?? null,
            'updated_at' => now(),
        ]);

        return $this->profile($request);
    }

    public function settings(Request $request): JsonResponse
    {
        $spv = $this->spvScope($request);
        if ($spv === null) {
            return $this->missingSpvResponse();
        }

        $companyName = (string) (DB::table('system_settings')
            ->where('setting_key', 'company_name')
            ->value('setting_value') ?? '');

        $hasBiometric = DB::table('face_registrations')
            ->where('employee_id', $spv->id)
            ->where('status', 'active')
            ->exists();

        return response()->json([
            'success' => true,
            'data' => [
                'workspace' => $companyName !== '' ? $companyName : 'PT Gapjoten Teknologi',
                'language' => 'Bahasa Indonesia',
                'timezone' => 'Waktu Indonesia Barat',
                'biometricActive' => $hasBiometric,
                'security' => $hasBiometric
                    ? 'Verifikasi biometrik dan enkripsi aktif.'
                    : 'Enkripsi sesi aktif. Verifikasi biometrik belum terdaftar.',
            ],
        ]);
    }

    private function spvScope(Request $request): ?object
    {
        $authUser = $request->attributes->get('auth_user');
        $userId = is_array($authUser) ? (int) ($authUser['id'] ?? 0) : 0;

        return DB::table('users')
            ->join('employees', 'employees.id', '=', 'users.employee_id')
            ->leftJoin('departments', 'departments.id', '=', 'employees.department_id')
            ->leftJoin('positions', 'positions.id', '=', 'employees.position_id')
            ->where('users.id', $userId)
            ->whereNotNull('employees.department_id')
            ->select(
                'employees.*',
                'users.email',
                'users.role',
                'departments.name as department_name',
                'positions.name as position_name'
            )
            ->first();
    }

    private function teamQuery(int $departmentId)
    {
        return DB::table('employees')
            ->join('users', 'users.employee_id', '=', 'employees.id')
            ->leftJoin('departments', 'departments.id', '=', 'employees.department_id')
            ->leftJoin('positions', 'positions.id', '=', 'employees.position_id')
            ->where('employees.department_id', $departmentId)
            ->where('users.role', 'karyawan')
            ->whereIn('employees.status', ['active', 'probation'])
            ->select(
                'employees.id',
                'employees.nip',
                'employees.full_name',
                'employees.gender',
                'employees.phone',
                'employees.join_date',
                'employees.status',
                'users.email',
                'departments.name as department',
                'positions.name as position'
            );
    }

    private function todayMonitoringQuery(int $departmentId)
    {
        $today = now()->toDateString();

        return DB::table('employees')
            ->join('users', 'users.employee_id', '=', 'employees.id')
            ->leftJoin('positions', 'positions.id', '=', 'employees.position_id')
            ->leftJoin('attendances', function ($join) use ($today): void {
                $join->on('attendances.employee_id', '=', 'employees.id')
                    ->where('attendances.date', '=', $today);
            })
            ->where('employees.department_id', $departmentId)
            ->where('users.role', 'karyawan')
            ->whereIn('employees.status', ['active', 'probation'])
            ->select(
                'employees.id as employee_id',
                'employees.nip',
                'employees.full_name',
                'positions.name as position',
                'attendances.date',
                'attendances.clock_in',
                'attendances.clock_out',
                'attendances.status',
                'attendances.method',
                'attendances.liveness_passed',
                'attendances.location_mode',
                'attendances.latitude',
                'attendances.longitude',
                'attendances.distance_meters',
                'attendances.outside_reason',
                'attendances.outside_duration',
                'attendances.notes'
            )
            ->orderBy('employees.full_name');
    }

    private function teamLeaveQuery(int $departmentId)
    {
        return DB::table('leave_requests')
            ->join('employees', 'employees.id', '=', 'leave_requests.employee_id')
            ->join('users', 'users.employee_id', '=', 'employees.id')
            ->leftJoin('positions', 'positions.id', '=', 'employees.position_id')
            ->leftJoin('users as approvers', 'approvers.id', '=', 'leave_requests.approved_by')
            ->leftJoin('employees as approver_emp', 'approver_emp.id', '=', 'approvers.employee_id')
            ->leftJoin('users as spv_users', 'spv_users.id', '=', 'leave_requests.spv_decided_by')
            ->leftJoin('employees as spv_emp', 'spv_emp.id', '=', 'spv_users.employee_id')
            ->where('employees.department_id', $departmentId)
            ->where('users.role', 'karyawan')
            ->select(
                'leave_requests.*',
                'employees.nip',
                'employees.full_name',
                'positions.name as position',
                'approver_emp.full_name as approver_name',
                'spv_emp.full_name as spv_approver_name'
            );
    }

    private function formatMonitoringRow(object $row): array
    {
        $status = $row->status ?: 'not_checked_in';
        $hasCheckIn = $row->clock_in !== null || in_array($status, ['present', 'late'], true);

        return [
            'employeeId' => (int) $row->employee_id,
            'nip' => $row->nip,
            'fullName' => $row->full_name,
            'position' => $row->position,
            'date' => $row->date ?: now()->toDateString(),
            'clockIn' => $row->clock_in,
            'clockOut' => $row->clock_out,
            'status' => $status,
            'location' => $hasCheckIn ? $this->formatRecordedLocation($row) : null,
            'method' => $row->method,
            'livenessPassed' => $row->liveness_passed !== null ? (bool) $row->liveness_passed : null,
            'locationMode' => $row->location_mode ?? null,
            'latitude' => isset($row->latitude) && $row->latitude !== null ? (float) $row->latitude : null,
            'longitude' => isset($row->longitude) && $row->longitude !== null ? (float) $row->longitude : null,
            'distanceMeters' => isset($row->distance_meters) && $row->distance_meters !== null ? (int) $row->distance_meters : null,
            'outsideReason' => $row->outside_reason ?? null,
            'outsideDuration' => $row->outside_duration ?? null,
            'notes' => $row->notes,
        ];
    }

    private function formatRecordedLocation(object $row): ?string
    {
        if ($row->latitude === null || $row->longitude === null) {
            return 'Koordinat GPS tidak tersedia';
        }

        return sprintf('GPS %.7f, %.7f', (float) $row->latitude, (float) $row->longitude);
    }

    private function officeLocationConfig(): array
    {
        $rows = DB::table('system_settings')
            ->whereIn('setting_key', ['office_location', 'office_latitude', 'office_longitude', 'office_radius_meters'])
            ->pluck('setting_value', 'setting_key')
            ->all();
        $location = trim((string) ($rows['office_location'] ?? ''));

        return [
            'officeLocation' => $location !== '' ? $location : 'Jl. Sindangkarsa RT 05/10 No. 100, Kel. Sukamaju Baru, Kec. Tapos, Depok, Jawa Barat',
            'officeLatitude' => is_numeric($rows['office_latitude'] ?? null) && (float) $rows['office_latitude'] >= -90 && (float) $rows['office_latitude'] <= 90 ? (float) $rows['office_latitude'] : -6.40091,
            'officeLongitude' => is_numeric($rows['office_longitude'] ?? null) && (float) $rows['office_longitude'] >= -180 && (float) $rows['office_longitude'] <= 180 ? (float) $rows['office_longitude'] : 106.87186,
            'officeRadiusMeters' => is_numeric($rows['office_radius_meters'] ?? null) && (int) $rows['office_radius_meters'] > 0 ? (int) $rows['office_radius_meters'] : 100,
        ];
    }

    private function buildWeeklyAvailability(array $teamMemberIds, int $totalMembers): array
    {
        $weekStart = now()->startOfWeek(Carbon::MONDAY);
        $weekEnd = $weekStart->copy()->addDays(4);
        $dayShort = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum'];
        $dayFull = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'];
        $months = [
            1 => 'Jan', 2 => 'Feb', 3 => 'Mar', 4 => 'Apr',
            5 => 'Mei', 6 => 'Jun', 7 => 'Jul', 8 => 'Agt',
            9 => 'Sep', 10 => 'Okt', 11 => 'Nov', 12 => 'Des',
        ];

        $rangeLabel = $weekStart->month === $weekEnd->month
            ? sprintf('%d–%d %s %d', $weekStart->day, $weekEnd->day, $months[$weekEnd->month], $weekEnd->year)
            : sprintf('%d %s–%d %s %d', $weekStart->day, $months[$weekStart->month], $weekEnd->day, $months[$weekEnd->month], $weekEnd->year);

        $attendancesByDate = [];
        $approvedLeaves = collect();

        if (! empty($teamMemberIds)) {
            $attendanceRows = DB::table('attendances')
                ->whereIn('employee_id', $teamMemberIds)
                ->whereBetween('date', [$weekStart->toDateString(), $weekEnd->toDateString()])
                ->select('employee_id', 'date', 'status')
                ->get();

            foreach ($attendanceRows as $row) {
                $attendancesByDate[$row->date][(int) $row->employee_id] = $row->status;
            }

            $approvedLeaves = DB::table('leave_requests')
                ->whereIn('employee_id', $teamMemberIds)
                ->where('status', 'approved')
                ->whereDate('start_date', '<=', $weekEnd->toDateString())
                ->whereDate('end_date', '>=', $weekStart->toDateString())
                ->select('employee_id', 'start_date', 'end_date')
                ->get();
        }

        $today = now()->toDateString();
        $days = [];
        $maxOff = 0;

        for ($offset = 0; $offset < 5; $offset++) {
            $dateObj = $weekStart->copy()->addDays($offset);
            $dateStr = $dateObj->toDateString();
            $dayStatuses = $attendancesByDate[$dateStr] ?? [];
            $offIds = [];
            $presentCount = 0;

            foreach ($dayStatuses as $empId => $status) {
                if (in_array($status, ['present', 'late'], true)) {
                    $presentCount++;
                } elseif (in_array($status, ['sick', 'leave', 'absent'], true)) {
                    $offIds[$empId] = true;
                }
            }

            foreach ($approvedLeaves as $leave) {
                $empId = (int) $leave->employee_id;
                if ($leave->start_date <= $dateStr && $leave->end_date >= $dateStr) {
                    $recordedStatus = $dayStatuses[$empId] ?? null;
                    if (! in_array($recordedStatus, ['present', 'late'], true)) {
                        $offIds[$empId] = true;
                    }
                }
            }

            $offCount = count($offIds);
            $availableCount = max($totalMembers - $offCount, 0);
            if ($offCount > $maxOff) {
                $maxOff = $offCount;
            }

            $days[] = [
                'day' => $dayShort[$offset],
                'fullDay' => $dayFull[$offset],
                'date' => $dateStr,
                'availableCount' => $availableCount,
                'offCount' => $offCount,
                'presentCount' => $presentCount,
                'totalMembers' => $totalMembers,
                'isToday' => $dateStr === $today,
            ];
        }

        if ($totalMembers === 0) {
            $notice = 'Belum ada anggota tim yang terdaftar di divisi Anda.';
        } elseif ($maxOff === 0) {
            $notice = "Seluruh {$totalMembers} anggota dijadwalkan hadir minggu ini.";
        } else {
            $peakDays = array_values(array_map(
                fn ($d) => $d['fullDay'],
                array_filter($days, fn ($d) => $d['offCount'] === $maxOff)
            ));
            $dayLabel = count($peakDays) > 1
                ? $peakDays[0].'–'.$peakDays[count($peakDays) - 1]
                : $peakDays[0];
            $notice = "{$dayLabel}: {$maxOff} anggota dijadwalkan tidak hadir.";
        }

        return [
            'days' => $days,
            'rangeLabel' => $rangeLabel,
            'notice' => $notice,
        ];
    }

    private function formatLeaveRow(object $row): array
    {
        return [
            'id' => (int) $row->id,
            'employeeId' => (int) $row->employee_id,
            'nip' => $row->nip,
            'fullName' => $row->full_name,
            'position' => $row->position,
            'leaveType' => $row->leave_type,
            'startDate' => $row->start_date,
            'endDate' => $row->end_date,
            'reason' => $row->reason,
            'hasMedicalCertificate' => ! empty($row->medical_certificate_path),
            'status' => $row->status,
            'spvApproverName' => $row->spv_approver_name ?? null,
            'spvDecisionNotes' => $row->spv_decision_notes ?? null,
            'spvDecidedAt' => $row->spv_decided_at ?? null,
            'approverName' => $row->approver_name,
            'decisionNotes' => $row->decision_notes ?? null,
            'createdAt' => $row->created_at,
        ];
    }

    private function authUserId(Request $request): int
    {
        $authUser = $request->attributes->get('auth_user');

        return is_array($authUser) ? (int) ($authUser['id'] ?? 0) : 0;
    }

    private function missingSpvResponse(): JsonResponse
    {
        return response()->json([
            'success' => false,
            'message' => 'Data divisi SPV tidak ditemukan.',
        ], 404);
    }
}
