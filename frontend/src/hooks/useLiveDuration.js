import { useEffect, useMemo, useState } from 'react';
import { computeElapsedSeconds, formatLiveDuration } from '../utils/formatters.js';

export const useLiveDuration = (attendance) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  const serverOffsetMs = useMemo(() => {
    if (!attendance?.serverTime) return 0;
    const parsed = Date.parse(attendance.serverTime);
    return Number.isFinite(parsed) ? parsed - Date.now() : 0;
  }, [attendance?.serverTime]);

  const isRunning = Boolean(attendance?.clockIn && !attendance?.clockOut);

  useEffect(() => {
    if (!isRunning) return undefined;
    setNowMs(Date.now());
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, [isRunning]);

  const elapsedSeconds = computeElapsedSeconds(attendance, nowMs, serverOffsetMs);

  return {
    elapsedSeconds,
    formattedDuration: formatLiveDuration(elapsedSeconds),
    isRunning,
  };
};
