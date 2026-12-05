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
        $threshold = $this->overtimeStartAt($clockOutAt->toDateString(), $rules);
        $isOvertime = $clockOutAt->greaterThan($threshold);
        $overtimeSeconds = $isOvertime ? max((int) $threshold->diffInSeconds($clockOutAt, false), 0) : 0;

        return [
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
