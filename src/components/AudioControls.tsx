import type { MouseEvent } from 'react';

interface AudioControlsProps {
  volume: number;
  muted: boolean;
  accentColor: string;
  onVolumeChange: (volume: number) => void;
  onToggleMute: (e: MouseEvent<HTMLButtonElement>) => void;
  onUiHover?: () => void;
  testIdPrefix?: string;
}

/**
 * Minimalist dark-matte Mute Toggle + hairline Volume Slider.
 * Zero backdrop-blur / shadowBlur so Canvas2D stays razor sharp at 60fps.
 */
export function AudioControls({
  volume,
  muted,
  accentColor,
  onVolumeChange,
  onToggleMute,
  onUiHover,
  testIdPrefix = 'audio',
}: AudioControlsProps) {
  const effectivePercent = muted ? 0 : Math.round(volume * 100);

  return (
    <div
      data-testid={`${testIdPrefix}-controls`}
      className="pointer-events-auto flex items-center h-9 px-1.5 gap-2 rounded-sm bg-[#12131a]/90 border border-white/15 hover:border-white/28 transition-colors duration-150"
    >
      <button
        type="button"
        tabIndex={-1}
        data-testid={`${testIdPrefix}-mute-btn`}
        onMouseEnter={onUiHover}
        onClick={onToggleMute}
        aria-label={muted ? 'Unmute audio' : 'Mute audio'}
        title={muted ? 'Unmute (M)' : 'Mute (M)'}
        className="cursor-pointer w-6 h-6 flex items-center justify-center rounded-sm text-[#cbd5e1] hover:text-[#f5f6fa] transition-colors duration-150 shrink-0"
      >
        {muted || effectivePercent === 0 ? (
          <svg
            viewBox="0 0 24 24"
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="square"
          >
            <path d="M11 5L6 9H3v6h3l5 4V5z" />
            <path d="M21 9l-6 6M15 9l6 6" />
          </svg>
        ) : effectivePercent < 45 ? (
          <svg
            viewBox="0 0 24 24"
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="square"
          >
            <path d="M11 5L6 9H3v6h3l5 4V5z" />
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          </svg>
        ) : (
          <svg
            viewBox="0 0 24 24"
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="square"
          >
            <path d="M11 5L6 9H3v6h3l5 4V5z" />
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            <path d="M18.8 5.2a9 9 0 0 1 0 13.6" />
          </svg>
        )}
      </button>

      {/* Hairline custom track + accessible range input */}
      <div className="relative w-16 sm:w-20 h-6 flex items-center shrink-0">
        <div className="w-full h-[2px] bg-white/18 rounded-full overflow-hidden">
          <div
            className="h-full transition-[width] duration-75"
            style={{
              width: `${effectivePercent}%`,
              backgroundColor: muted ? 'rgba(203, 213, 225, 0.35)' : accentColor,
            }}
          />
        </div>
        <div
          className="pointer-events-none absolute w-2 h-2 rounded-full border border-[#0e0f14] -translate-x-1/2"
          style={{
            left: `${effectivePercent}%`,
            backgroundColor: muted ? '#64748b' : '#f5f6fa',
          }}
        />
        <input
          type="range"
          tabIndex={-1}
          min={0}
          max={100}
          step={1}
          value={effectivePercent}
          data-testid={`${testIdPrefix}-volume-slider`}
          aria-label="Master volume"
          title={`Volume: ${effectivePercent}%`}
          onChange={(e) => {
            onVolumeChange(Number(e.target.value) / 100);
          }}
          onMouseUp={(e) => e.currentTarget.blur()}
          onTouchEnd={(e) => e.currentTarget.blur()}
          className="cursor-pointer absolute inset-0 w-full h-full opacity-0"
        />
      </div>

      <span className="font-mono-hud text-[10px] tracking-wider text-[#94a3b8] w-7 text-right tabular-nums select-none shrink-0 pr-0.5">
        {effectivePercent}
      </span>
    </div>
  );
}
