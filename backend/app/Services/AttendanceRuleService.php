<?php

namespace App\Services;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class AttendanceRuleService
{
    public const DEFAULT_WORK_START = '08:00';
    public const DEFAULT_WORK_END = '17:00';
    public const DEFAULT_LATE_TOLERANCE_MINUTES = 0;
    public const DEFAULT_OVERTIME_START = '18:00';
    public const DEFAULT_OFFICE_LOCATION = 'Jl. Sindangkarsa RT 05/10 No. 100, Kel. Sukamaju Baru, Kec. Tapos, Depok, Jawa Barat';
    public const DEFAULT_OFFICE_LATITUDE = -6.4115367;
    public const DEFAULT_OFFICE_LONGITUDE = 106.8748398;
    public const DEFAULT_OFFICE_RADIUS_METERS = 100;

    /** @var array<string, bool> */
    private array $columnCache = [];

    /**
     * Load active work schedule rules from system_settings with safe defaults.
     */
    public function getRules(): array
    {
        $rows = DB::table('system_settings')
            ->whereIn('setting_key', [
                'work_start',
                'work_end',
                'late_tolerance_minutes',
                'overtime_start',
            ])
            ->pluck('setting_value', 'setting_key')
            ->all();

        $workStart = $this->validTime($rows['work_start'] ?? null, self::DEFAULT_WORK_START);
        $workEnd = $this->validTime($rows['work_end'] ?? null, self::DEFAULT_WORK_END);
        $toleranceRaw = $rows['late_tolerance_minutes'] ?? null;
        $tolerance = is_numeric($toleranceRaw)
            ? max((int) $toleranceRaw, 0)
            : self::DEFAULT_LATE_TOLERANCE_MINUTES;
        $overtimeStart = $this->validTime($rows['overtime_start'] ?? null, self::DEFAULT_OVERTIME_START);

        $lateDeadline = Carbon::createFromTimeString($workStart)
            ->addMinutes($tolerance)
            ->format('H:i');

        return [
            'workStart' => $workStart,
            'workEnd' => $workEnd,
            'lateToleranceMinutes' => $tolerance,
            'lateDeadline' => $lateDeadline,
            'overtimeStart' => $overtimeStart,
        ];
    }

    /**
     * Load the office geofence configuration with safe defaults.
     */
    public function getOfficeLocation(): array
    {
        $rows = DB::table('system_settings')
            ->whereIn('setting_key', [
                'office_location',
                'office_latitude',
                'office_longitude',
                'office_radius_meters',
            ])
            ->pluck('setting_value', 'setting_key')
            ->all();

        $latitude = is_numeric($rows['office_latitude'] ?? null)
            && (float) $rows['office_latitude'] >= -90
            && (float) $rows['office_latitude'] <= 90
            ? (float) $rows['office_latitude']
            : self::DEFAULT_OFFICE_LATITUDE;
        $longitude = is_numeric($rows['office_longitude'] ?? null)
            && (float) $rows['office_longitude'] >= -180
            && (float) $rows['office_longitude'] <= 180
            ? (float) $rows['office_longitude']
            : self::DEFAULT_OFFICE_LONGITUDE;
        $radius = is_numeric($rows['office_radius_meters'] ?? null)
            && (int) $rows['office_radius_meters'] > 0
            ? (int) $rows['office_radius_meters']
            : self::DEFAULT_OFFICE_RADIUS_METERS;
        $location = trim((string) ($rows['office_location'] ?? ''));

        return [
            'officeLocation' => $location !== '' ? $location : self::DEFAULT_OFFICE_LOCATION,
            'officeLatitude' => $latitude,
            'officeLongitude' => $longitude,
            'officeRadiusMeters' => $radius,
        ];
    }

    /**
     * Validate and normalize the location payload for a Clock In/Out request.
     */
    public function validateAttendanceLocation(array $data): array
    {
        $mode = $data['location_mode'] ?? 'inside_office';
        $latitude = $data['latitude'] ?? null;
        $longitude = $data['longitude'] ?? null;
        $reason = trim((string) ($data['outside_reason'] ?? ''));
        $duration = trim((string) ($data['outside_duration'] ?? ''));
        $hasLatitude = $latitude !== null && $latitude !== '';
        $hasLongitude = $longitude !== null && $longitude !== '';

        if ($hasLatitude !== $hasLongitude) {
            return [
                'valid' => false,
                'message' => 'Koordinat GPS harus diisi lengkap (latitude dan longitude).',
            ];
        }

        $office = $this->getOfficeLocation();
        $distance = null;
        if ($hasLatitude && $hasLongitude) {
            $distance = $this->distanceInMeters(
                (float) $latitude,
                (float) $longitude,
                $office['officeLatitude'],
                $office['officeLongitude']
            );
        }

        if ($mode === 'inside_office') {
            if ($distance === null) {
                return [
                    'valid' => false,
                    'message' => 'Koordinat GPS wajib tersedia untuk absensi di dalam kantor.',
                ];
            }

            if ($distance > $office['officeRadiusMeters']) {
                return [
                    'valid' => false,
                    'message' => sprintf(
                        'Tidak bisa absen karena Anda berada di luar zona kantor (jarak %d m, maksimal radius %d m).',
                        $distance,
                        $office['officeRadiusMeters']
                    ),
                ];
            }
        }

        if ($mode === 'outside_office' && ($reason === '' || $duration === '')) {
            return [
                'valid' => false,
                'message' => 'Alasan dan durasi absen di luar kantor wajib diisi.',
            ];
        }

        return [
            'valid' => true,
            'locationMode' => $mode,
            'latitude' => $hasLatitude ? round((float) $latitude, 7) : null,
            'longitude' => $hasLongitude ? round((float) $longitude, 7) : null,
            'distanceMeters' => $distance,
            'outsideReason' => $mode === 'outside_office' ? $reason : null,
            'outsideDuration' => $mode === 'outside_office' ? $duration : null,
        ];
    }

    public function distanceInMeters(float $latitude, float $longitude, float $officeLatitude, float $officeLongitude): int
    {
        $earthRadius = 6371000;
        $latitudeDelta = deg2rad($officeLatitude - $latitude);
        $longitudeDelta = deg2rad($officeLongitude - $longitude);
        $latitudeOne = deg2rad($latitude);
        $latitudeTwo = deg2rad($officeLatitude);

        $a = sin($latitudeDelta / 2) ** 2
            + cos($latitudeOne) * cos($latitudeTwo) * sin($longitudeDelta / 2) ** 2;
        $distance = 2 * $earthRadius * asin(min(1, sqrt($a)));

        return (int) round($distance);
    }

    public function lateDeadlineAt(string $date, ?array $rules = null): Carbon
    {
        $rules ??= $this->getRules();

        return Carbon::parse($date.' '.$rules['workStart'].':00')
            ->addMinutes($rules['lateToleranceMinutes']);
    }

    public function overtimeStartAt(string $date, ?array $rules = null): Carbon
    {
        $rules ??= $this->getRules();

        return Carbon::parse($date.' '.$rules['overtimeStart'].':00');
    }

    /**
     * Evaluate whether a Clock In timestamp exceeds the allowed entry deadline.
     */
    public function evaluateClockIn(Carbon $clockInAt, ?array $rules = null): array
    {
        $rules ??= $this->getRules();
        $deadline = $this->lateDeadlineAt($clockInAt->toDateString(), $rules);
        $isLate = $clockInAt->greaterThan($deadline);
        $lateSeconds = $isLate ? max((int) $deadline->diffInSeconds($clockInAt, false), 0) : 0;

        return [
            'isLate' => $isLate,
            'lateSeconds' => $lateSeconds,
            'lateMinutes' => intdiv($lateSeconds, 60),
        ];
    }

    /**
     * Evaluate whether a Clock Out timestamp exceeds the overtime start threshold.
     */
    public function evaluateClockOut(Carbon $clockOutAt, ?array $rules = null): array
    {
        $rules ??= $this->getRules();
        $workEndAt = Carbon::parse($clockOutAt->toDateString().' '.$rules['workEnd'].':00');
        $isEarly = $clockOutAt->lessThan($workEndAt);
        $earlyMinutes = $isEarly ? max((int) $clockOutAt->diffInMinutes($workEndAt, false), 0) : 0;

        $threshold = $this->overtimeStartAt($clockOutAt->toDateString(), $rules);
        $isOvertime = $clockOutAt->greaterThan($threshold);
        $overtimeSeconds = $isOvertime ? max((int) $threshold->diffInSeconds($clockOutAt, false), 0) : 0;

        return [
            'isEarly' => $isEarly,
            'earlyMinutes' => $earlyMinutes,
            'isOvertime' => $isOvertime,
            'overtimeSeconds' => $overtimeSeconds,
            'overtimeMinutes' => intdiv($overtimeSeconds, 60),
        ];
    }

    /**
     * Compute late and overtime metrics uniformly for any attendance row.
     */
    public function metricsForRow(?object $row, ?array $rules = null): array
    {
        if ($row === null) {
            return [
                'lateSeconds' => 0,
                'lateMinutes' => 0,
                'isOvertime' => false,
                'overtimeSeconds' => 0,
                'overtimeMinutes' => 0,
            ];
        }

        $rules ??= $this->getRules();
        $date = (string) ($row->date ?: now()->toDateString());

        $lateSeconds = 0;
        $lateMinutes = 0;
        if (($row->status ?? null) === 'late' && ! empty($row->clock_in)) {
            $clockInAt = Carbon::parse($date.' '.$row->clock_in);
            $lateInfo = $this->evaluateClockIn($clockInAt, $rules);
            $lateSeconds = $lateInfo['lateSeconds'];
            $lateMinutes = $lateInfo['lateMinutes'];
        } elseif (($row->status ?? null) === 'late' && isset($row->late_minutes) && (int) $row->late_minutes > 0) {
            $lateMinutes = (int) $row->late_minutes;
            $lateSeconds = $lateMinutes * 60;
        }

        $isOvertime = false;
        $overtimeSeconds = 0;
        $overtimeMinutes = 0;
        if (! empty($row->clock_out)) {
            $clockOutAt = Carbon::parse($date.' '.$row->clock_out);
            $otInfo = $this->evaluateClockOut($clockOutAt, $rules);
            $isOvertime = $otInfo['isOvertime'];
            $overtimeSeconds = $otInfo['overtimeSeconds'];
            $overtimeMinutes = $otInfo['overtimeMinutes'];
        }

        return [
            'lateSeconds' => $lateSeconds,
            'lateMinutes' => $lateMinutes,
            'isOvertime' => $isOvertime,
            'overtimeSeconds' => $overtimeSeconds,
            'overtimeMinutes' => $overtimeMinutes,
        ];
    }

    /**
     * Determine monthly discipline/punishment level from accumulated late count.
     */
    public function evaluateDiscipline(int $lateCount, int $totalLateMinutes = 0): array
    {
        $count = max($lateCount, 0);
        $minutes = max($totalLateMinutes, 0);

        if ($count === 0) {
            return [
                'code' => 'safe',
                'label' => 'Aman',
                'tone' => 'safe',
                'lateCount' => 0,
                'totalLateMinutes' => 0,
                'nextThreshold' => 1,
                'message' => 'Kedisiplinan sangat baik — belum ada keterlambatan bulan ini.',
            ];
        }

        if ($count <= 2) {
            return [
                'code' => 'warning',
                'label' => 'Peringatan Ringan',
                'tone' => 'warning',
                'lateCount' => $count,
                'totalLateMinutes' => $minutes,
                'nextThreshold' => 3,
                'summonedBy' => 'SPV',
                'message' => 'Peringatan dari SPV (1–2x terlambat): harap segera menghadap ke SPV divisi Anda untuk pembinaan agar tidak terkena SP 1.',
            ];
        }

        if ($count <= 4) {
            return [
                'code' => 'sp1',
                'label' => 'SP 1',
                'tone' => 'sp1',
                'lateCount' => $count,
                'totalLateMinutes' => $minutes,
                'nextThreshold' => 5,
                'summonedBy' => 'HRD',
                'message' => 'Panggilan dari HRD — Surat Peringatan 1 aktif (3–4x terlambat). Harap segera menghadap ke HRD untuk tindak lanjut.',
            ];
        }

        if ($count <= 6) {
            return [
                'code' => 'sp2',
                'label' => 'SP 2',
                'tone' => 'sp2',
                'lateCount' => $count,
                'totalLateMinutes' => $minutes,
                'nextThreshold' => 7,
                'summonedBy' => 'HRD',
                'message' => 'Panggilan dari HRD — Surat Peringatan 2 aktif (5–6x terlambat). Harap segera menghadap ke HRD untuk pembinaan resmi.',
            ];
        }

        return [
            'code' => 'sp3',
            'label' => 'SP 3',
            'tone' => 'sp3',
            'lateCount' => $count,
            'totalLateMinutes' => $minutes,
            'nextThreshold' => null,
            'summonedBy' => 'HRD',
            'message' => 'Panggilan dari HRD — Surat Peringatan 3 aktif (≥ 7x terlambat). Harap segera menghadap ke HRD untuk tindak lanjut resmi.',
        ];
    }

    /**
     * Filter metric columns so writes never fail if optional schema columns are absent.
     */
    public function metricWritePayload(array $metrics): array
    {
        $payload = [];
        if ($this->hasAttendanceColumn('late_minutes') && array_key_exists('late_minutes', $metrics)) {
            $payload['late_minutes'] = max((int) $metrics['late_minutes'], 0);
        }
        if ($this->hasAttendanceColumn('overtime_minutes') && array_key_exists('overtime_minutes', $metrics)) {
            $payload['overtime_minutes'] = max((int) $metrics['overtime_minutes'], 0);
        }
        if ($this->hasAttendanceColumn('face_match_score') && array_key_exists('face_match_score', $metrics)) {
            $payload['face_match_score'] = $metrics['face_match_score'] !== null
                ? round((float) $metrics['face_match_score'], 1)
                : null;
        }

        return $payload;
    }

    private function hasAttendanceColumn(string $column): bool
    {
        if (! array_key_exists($column, $this->columnCache)) {
            $this->columnCache[$column] = Schema::hasColumn('attendances', $column);
        }

        return $this->columnCache[$column];
    }

    private function validTime(mixed $value, string $fallback): string
    {
        return is_string($value) && preg_match('/^\d{2}:\d{2}$/', $value) ? $value : $fallback;
    }
}
