import React from 'react';

interface WaveProgressRingProps {
  /** Progress value between 0 and 100 */
  percent: number;
  /** Diameter in pixels */
  size?: number;
  /** Optional subtitle displayed below the percentage */
  label?: string;
  /** Visual tone */
  tone?: 'emerald' | 'amber' | 'sky';
  className?: string;
}

/**
 * Circular liquid/wave progress indicator inspired by the user's sketch (70%).
 * Uses SVG clip paths + CSS transform only (compositor-friendly) and respects
 * prefers-reduced-motion.
 */
export function WaveProgressRing({
  percent,
  size = 112,
  label,
  tone = 'emerald',
  className = '',
}: WaveProgressRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const clipId = `wave-clip-${uid}`;

  // y position of the liquid surface inside a 100x100 viewBox
  const surfaceY = 100 - clamped;

  const colors =
    tone === 'amber'
      ? {
          ring: 'border-amber-500/80 dark:border-amber-400/70',
          waveBack: '#f59e0b',
          waveFront: '#d97706',
          bg: 'bg-amber-50/70 dark:bg-amber-950/30',
        }
      : tone === 'sky'
        ? {
            ring: 'border-sky-500/80 dark:border-sky-400/70',
            waveBack: '#38bdf8',
            waveFront: '#0284c7',
            bg: 'bg-sky-50/70 dark:bg-sky-950/30',
          }
        : {
            ring: 'border-emerald-600/80 dark:border-emerald-400/70',
            waveBack: '#34d399',
            waveFront: '#059669',
            bg: 'bg-emerald-50/70 dark:bg-emerald-950/30',
          };

  const textContrastClass =
    clamped >= 52
      ? 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]'
      : 'text-slate-900 dark:text-slate-100';

  return (
    <div
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label ? `${label} : ${clamped}%` : `${clamped}%`}
      style={{ width: size, height: size }}
      className={`relative rounded-full border-2 ${colors.ring} ${colors.bg} overflow-hidden flex flex-col items-center justify-center shrink-0 select-none ${className}`}
    >
      <svg
        viewBox="0 0 100 100"
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx="50" cy="50" r="49" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          {/* Back wave */}
          <path
            d={`M -40 ${surfaceY} Q -15 ${surfaceY - 8} 10 ${surfaceY} T 60 ${surfaceY} T 110 ${surfaceY} T 160 ${surfaceY} V 120 H -40 Z`}
            fill={colors.waveBack}
            opacity="0.5"
            className="motion-safe:animate-[pulse_4s_ease-in-out_infinite]"
          />
          {/* Front wave */}
          <path
            d={`M -20 ${surfaceY + 2} Q 5 ${surfaceY + 9} 30 ${surfaceY + 2} T 80 ${surfaceY + 2} T 130 ${surfaceY + 2} V 120 H -20 Z`}
            fill={colors.waveFront}
            opacity="0.92"
          />
        </g>
      </svg>

      <div className="relative z-10 flex flex-col items-center justify-center text-center leading-tight px-1">
        <span className={`font-mono-num font-extrabold tabular-nums text-lg sm:text-xl ${textContrastClass}`}>
          {clamped}%
        </span>
        {label && (
          <span className={`text-[10px] font-semibold mt-0.5 truncate max-w-[82px] ${textContrastClass}`}>
            {label}
          </span>
        )}
      </div>
    </div>
  );
}
