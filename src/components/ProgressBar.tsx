import type { ProgressEventData } from '../core';

interface ProgressBarProps {
  progress: ProgressEventData | null;
  label?: string;
}

export function ProgressBar({ progress, label }: ProgressBarProps) {
  if (!progress) return null;
  const clamped = Math.max(0, Math.min(100, progress.percent));

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <div className="flex items-center justify-between text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
        <span>{label || progress.stage || 'Processing...'}</span>
        <span className="tabular-nums">{clamped}%</span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        aria-label={label || progress.stage || 'Processing progress'}
        className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
      >
        <div
          className="h-full rounded-full bg-blue-600 dark:bg-blue-500 transition-all duration-150"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
