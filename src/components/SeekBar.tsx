import { useCallback, useEffect, useRef, useState } from 'react';
import { clamp } from '../utils/format';

interface SeekBarProps {
  value: number;
  max: number;
  onCommit: (value: number) => void;
  label: string;
  /** 细一点的音量条用 compact */
  compact?: boolean;
}

/** 可拖拽进度条：拖动时只本地预览，松手才提交，避免频繁 seek */
export function SeekBar({ value, max, onCommit, label, compact }: SeekBarProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);
  const [draft, setDraft] = useState<number | null>(null);

  const ratioOf = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el || max <= 0) return 0;
      const rect = el.getBoundingClientRect();
      return clamp((clientX - rect.left) / rect.width, 0, 1);
    },
    [max],
  );

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!dragging.current) return;
      setDraft(ratioOf(event.clientX) * max);
    };
    const up = (event: PointerEvent) => {
      if (!dragging.current) return;
      dragging.current = false;
      setDraft(null);
      onCommit(ratioOf(event.clientX) * max);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [ratioOf, max, onCommit]);

  const shown = draft ?? value;
  const percent = max > 0 ? clamp((shown / max) * 100, 0, 100) : 0;

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = max > 0 ? Math.max(1, max / 50) : 1;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      onCommit(clamp(value + step, 0, max));
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      onCommit(clamp(value - step, 0, max));
    }
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(shown)}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (max <= 0) return;
        event.preventDefault();
        dragging.current = true;
        setDraft(ratioOf(event.clientX) * max);
      }}
      className={`group relative flex items-center ${compact ? 'h-4' : 'h-6'} cursor-pointer outline-none`}
    >
      <div
        className={`relative w-full rounded-full bg-black/[0.09] transition-all ${
          compact ? 'h-[3px] group-hover:h-1' : 'h-1 group-hover:h-1.5'
        }`}
      >
        <div
          className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-100 ${
            compact ? '' : 'seek-fill'
          }`}
          style={{
            width: `${percent}%`,
            background: 'linear-gradient(90deg, color-mix(in srgb, var(--accent) 55%, #1d1a16), var(--accent))',
          }}
        />
        <div
          className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white opacity-0 shadow-[0_1px_4px_rgba(0,0,0,0.35)] ring-1 ring-black/10 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          style={{ left: `${percent}%` }}
        />
      </div>
    </div>
  );
}
