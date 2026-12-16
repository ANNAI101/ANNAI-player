import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LyricLine, RepeatMode, Track } from '../types';
import { clamp, formatTime } from '../utils/format';
import {
  FullscreenExitIcon,
  FullscreenIcon,
  HeartIcon,
  MusicIcon,
  MuteIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  QueueIcon,
  RepeatIcon,
  RepeatOneIcon,
  ShuffleIcon,
  VolumeIcon,
} from './Icons';

/* ============================================================
   全屏「样式二」：背景是虚化的封面，左边一张大封面 + 歌名，
   右边是跟着走的大歌词，底部一条通栏玻璃播放条（顶部细进度）。
   ============================================================ */

interface RecitalStageProps {
  track: Track | null;
  lines: LyricLine[];
  activeIndex: number;
  isPlaying: boolean;
  scale?: number;
  onSeek: (time: number) => void;
}

export function RecitalStage({ track, lines, activeIndex, isPlaying, scale = 1, onSeek }: RecitalStageProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [shift, setShift] = useState(0);

  /* 让当前这句停在可视区中间：量出它的位置再整体位移，比 scrollIntoView 稳 */
  useLayoutEffect(() => {
    const box = boxRef.current;
    const item = innerRef.current?.querySelector<HTMLElement>(`[data-line="${activeIndex}"]`);
    if (!box || !item) return;
    const target = item.offsetTop + item.offsetHeight / 2 - box.clientHeight / 2;
    setShift(Math.max(0, target));
  }, [activeIndex, lines, scale]);

  useEffect(() => {
    const onResize = () => {
      const box = boxRef.current;
      const item = innerRef.current?.querySelector<HTMLElement>(`[data-line="${activeIndex}"]`);
      if (!box || !item) return;
      setShift(Math.max(0, item.offsetTop + item.offsetHeight / 2 - box.clientHeight / 2));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [activeIndex]);

  const cover = track?.cover;

  return (
    <div className="relative z-10 flex h-full min-h-0 flex-col pb-[92px]">
      {/* 背景：封面虚化 + 压暗，保证白字有对比 */}
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        {cover ? (
          <img
            src={cover}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="h-full w-full scale-[1.5] object-cover blur-[64px] saturate-[1.15] brightness-[0.55]"
          />
        ) : (
          <div className="h-full w-full bg-[#26221d]" />
        )}
        <div className="absolute inset-0 bg-[radial-gradient(120%_100%_at_50%_0%,rgba(0,0,0,0.15)_0%,rgba(0,0,0,0.6)_100%)]" />
        <div className="absolute inset-x-0 top-0 h-[20vh] bg-gradient-to-b from-black/40 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-[26vh] bg-gradient-to-t from-black/45 to-transparent" />
      </div>

      <div className="mx-auto flex min-h-0 w-full max-w-[1180px] flex-1 items-center justify-center gap-10 px-6 md:translate-x-[3.2vw] md:gap-20 md:px-12">
        {/* 左：大封面 */}
        <div className="hidden w-[268px] shrink-0 md:block xl:w-[300px]">
          <div className="relative aspect-square w-full overflow-hidden rounded-[26px] bg-white/10 shadow-[0_46px_90px_-40px_rgba(0,0,0,0.85)] ring-1 ring-white/15">
            {cover ? (
              <img
                src={cover}
                alt={track?.title ?? ''}
                draggable={false}
                className={`h-full w-full object-cover ${isPlaying ? '' : 'scale-[0.99] opacity-95'} transition`}
              />
            ) : (
              <span className="grid h-full w-full place-items-center text-white/40">
                <MusicIcon width={40} height={40} />
              </span>
            )}
            {isPlaying ? (
              <span className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/35 to-transparent" />
            ) : null}
          </div>
          <p className="mt-6 truncate text-[24px] font-semibold leading-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)] xl:text-[26px]">
            {track?.title || '还没有选择歌曲'}
          </p>
          <p className="mt-1.5 truncate text-[12.5px] text-white/65">
            {track ? track.artist || '未知歌手' : '从左边挑一首开始'}
            {track?.album ? ` · ${track.album}` : ''}
          </p>
        </div>

        {/* 右：歌词 */}
        <div className="relative min-h-0 min-w-0 flex-1 self-stretch md:max-w-[640px]">
          {lines.length ? (
            <div
              ref={boxRef}
              className="relative h-full overflow-hidden"
              style={{
                maskImage: 'linear-gradient(to bottom, transparent 0%, #000 17%, #000 84%, transparent 100%)',
                WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, #000 17%, #000 84%, transparent 100%)',
              }}
            >
              <div
                ref={innerRef}
                className="relative py-[34vh] transition-transform duration-[620ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
                style={{ transform: `translateY(${-shift}px)` }}
              >
                {lines.map((line, i) => {
                  const active = i === activeIndex;
                  return (
                    <button
                      key={`${line.time}-${i}`}
                      type="button"
                      data-line={i}
                      onClick={() => onSeek(line.time)}
                      className={`block w-full rounded-2xl px-2 py-2.5 text-left transition-[color,opacity,transform] duration-300 ${
                        active
                          ? 'text-white'
                          : 'text-white/35 hover:text-white/60'
                      }`}
                      style={{ transform: active ? 'translateX(6px)' : 'none' }}
                    >
                      <span
                        className={`block leading-snug ${active ? 'font-semibold' : 'font-normal'}`}
                        style={{ fontSize: `${(active ? 25 : 23) * scale}px` }}
                      >
                        {line.text || '·'}
                      </span>
                      {line.translation ? (
                        <span
                          className={`mt-1 block leading-snug ${active ? 'text-white/60' : 'text-white/25'}`}
                          style={{ fontSize: `${12.5 * scale}px` }}
                        >
                          {line.translation}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid h-full place-items-center text-[13px] text-white/45">这首歌还没有歌词</div>
          )}

          {/* 手机端没有左栏，这里补一个迷你封面 + 歌名 */}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-3 md:hidden">
            {cover ? (
              <img src={cover} alt="" draggable={false} className="h-12 w-12 rounded-xl object-cover ring-1 ring-white/20" />
            ) : null}
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold text-white">{track?.title || '还没有选择歌曲'}</p>
              <p className="truncate text-[11px] text-white/60">{track?.artist || '选择一首开始'}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- 底部通栏播放条 ---------------- */

interface RecitalDockProps {
  track: Track | null;
  isPlaying: boolean;
  hasTrack: boolean;
  position: number;
  duration: number;
  shuffle: boolean;
  repeat: RepeatMode;
  volume: number;
  muted: boolean;
  queueCount: number;
  favorite: boolean;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (value: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleMute: () => void;
  onVolume: (value: number) => void;
  onToggleFavorite: () => void;
  onOpenQueue: () => void;
  onExit: () => void;
  /** 是否已进入整页全屏，用来切换「全屏 / 缩回」图标 */
  fullscreen: boolean;
  onToggleFull: () => void;
}

export function RecitalDock(props: RecitalDockProps) {
  const [drag, setDrag] = useState<number | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const duration = props.duration || 0;
  const shown = drag ?? props.position;
  const percent = duration > 0 ? clamp((shown / duration) * 100, 0, 100) : 0;

  const ratioOf = (clientX: number) => {
    const el = barRef.current;
    if (!el || duration <= 0) return 0;
    const rect = el.getBoundingClientRect();
    return clamp((clientX - rect.left) / rect.width, 0, 1);
  };

  useEffect(() => {
    if (drag === null) return;
    const move = (event: PointerEvent) => setDrag(ratioOf(event.clientX) * duration);
    const up = (event: PointerEvent) => {
      const value = ratioOf(event.clientX) * duration;
      setDrag(null);
      props.onSeek(value);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [drag, duration]);

  const iconBtn =
    'grid h-9 w-9 place-items-center rounded-full text-white/75 transition hover:bg-white/10 hover:text-white';

  return (
    <div className="fixed inset-x-0 bottom-0 z-30">
      <div className="relative border-t border-white/12 bg-[rgba(16,14,12,0.46)] backdrop-blur-2xl">
        {/* 顶部细进度：整条都能点、能拖 */}
        <div
          ref={barRef}
          role="slider"
          tabIndex={0}
          aria-label="播放进度"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(shown)}
          onPointerDown={(event) => {
            if (duration <= 0) return;
            event.preventDefault();
            setDrag(ratioOf(event.clientX) * duration);
          }}
          onKeyDown={(event) => {
            const step = stepOf(duration);
            if (event.key === 'ArrowRight') props.onSeek(clamp(props.position + step, 0, duration));
            if (event.key === 'ArrowLeft') props.onSeek(clamp(props.position - step, 0, duration));
          }}
          className="group absolute inset-x-0 -top-[3px] h-[7px] cursor-pointer outline-none"
        >
          <div className="absolute inset-x-0 top-[2px] h-[3px] bg-white/15">
            <div
              className="h-full transition-[width] duration-100"
              style={{
                width: `${percent}%`,
                background:
                  'linear-gradient(90deg, color-mix(in srgb, var(--accent) 45%, #ffffff), var(--accent))',
              }}
            />
          </div>
          <div
            className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white opacity-0 shadow-[0_1px_6px_rgba(0,0,0,0.5)] transition-opacity group-hover:opacity-100"
            style={{ left: `${percent}%` }}
          />
        </div>

        <div className="mx-auto flex h-[76px] w-full max-w-[1320px] items-center gap-4 px-4 sm:gap-6 sm:px-6">
          {/* 左：封面缩略 + 歌名 */}
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:max-w-[260px]">
            <button
              type="button"
              onClick={props.onExit}
              title="点击封面退出全屏"
              aria-label="退出全屏"
              className="group relative block h-11 w-11 shrink-0 overflow-hidden rounded-[10px] bg-white/10 ring-1 ring-white/15 transition hover:scale-105 hover:ring-white/45 active:scale-95"
            >
              {props.track?.cover ? (
                <img src={props.track.cover} alt="" draggable={false} className="h-full w-full object-cover" />
              ) : (
                <span className="grid h-full w-full place-items-center text-white/40">
                  <MusicIcon width={16} height={16} />
                </span>
              )}
              <span className="pointer-events-none absolute inset-0 grid place-items-center bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <path d="m16 17 5-5-5-5M21 12H9" />
                </svg>
              </span>
            </button>
            <span className="min-w-0">
              <span className="block truncate text-[12.5px] font-medium text-white">
                {props.track?.title || '还没有选择歌曲'}
              </span>
              <span className="block truncate text-[10.5px] text-white/55">
                {props.track?.artist || '选一首歌开始'}
              </span>
            </span>
            <button
              type="button"
              onClick={props.onToggleFavorite}
              disabled={!props.hasTrack}
              title={props.favorite ? '取消喜欢' : '喜欢'}
              aria-label={props.favorite ? '取消喜欢' : '喜欢'}
              className={`${iconBtn} ml-0.5 hidden shrink-0 sm:grid ${props.favorite ? 'text-rose-300' : ''} disabled:opacity-40`}
            >
              <HeartIcon filled={props.favorite} width={15} height={15} />
            </button>
          </div>

          {/* 中：控制 */}
          <div className="flex flex-1 items-center justify-center gap-1.5 sm:gap-3">
            <button
              type="button"
              onClick={props.onToggleShuffle}
              aria-pressed={props.shuffle}
              title={props.shuffle ? '随机播放：开' : '随机播放：关'}
              className={`${iconBtn} ${props.shuffle ? 'text-white' : ''}`}
            >
              <ShuffleIcon width={16} height={16} />
            </button>
            <button type="button" onClick={props.onPrev} title="上一首" className={iconBtn}>
              <PrevIcon width={18} height={18} />
            </button>
            <button
              type="button"
              onClick={props.onToggle}
              aria-label={props.isPlaying ? '暂停' : '播放'}
              className="grid h-11 w-11 place-items-center rounded-full bg-white text-[#1b1712] shadow-[0_10px_26px_-12px_rgba(0,0,0,0.9)] transition hover:scale-[1.04] active:scale-95"
            >
              {props.isPlaying ? <PauseIcon width={18} height={18} /> : <PlayIcon width={18} height={18} />}
            </button>
            <button type="button" onClick={props.onNext} title="下一首" className={iconBtn}>
              <NextIcon width={18} height={18} />
            </button>
            <button
              type="button"
              onClick={props.onCycleRepeat}
              aria-pressed={props.repeat !== 'off'}
              title={props.repeat === 'off' ? '列表循环：关' : props.repeat === 'one' ? '单曲循环' : '列表循环'}
              className={`${iconBtn} ${props.repeat !== 'off' ? 'text-white' : ''}`}
            >
              {props.repeat === 'one' ? (
                <RepeatOneIcon width={16} height={16} />
              ) : (
                <RepeatIcon width={16} height={16} />
              )}
            </button>
          </div>

          {/* 右：时间 / 音量 / 队列 / 样式 */}
          <div className="flex flex-1 items-center justify-end gap-1.5 sm:max-w-[300px] sm:gap-2.5">
            <span className="numeric hidden text-[11px] tabular-nums text-white/60 sm:inline">
              {formatTime(shown)}/{formatTime(duration)}
            </span>
            <button
              type="button"
              onClick={props.onToggleMute}
              title={props.muted ? '取消静音' : '静音'}
              aria-label={props.muted ? '取消静音' : '静音'}
              className={`${iconBtn} hidden sm:grid`}
            >
              {props.muted || props.volume === 0 ? (
                <MuteIcon width={16} height={16} />
              ) : (
                <VolumeIcon width={16} height={16} />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={props.muted ? 0 : props.volume}
              onChange={(event) => props.onVolume(Number(event.target.value))}
              aria-label="音量"
              className="recital-vol hidden w-[74px] lg:block"
            />
            <button
              type="button"
              onClick={props.onToggleFull}
              title={props.fullscreen ? '退出全屏（F11 / Esc）' : '全屏（F11）'}
              aria-label={props.fullscreen ? '退出全屏' : '全屏'}
              className={`${iconBtn} hidden sm:grid`}
            >
              {props.fullscreen ? (
                <FullscreenExitIcon width={17} height={17} />
              ) : (
                <FullscreenIcon width={17} height={17} />
              )}
            </button>
            <button
              type="button"
              onClick={props.onOpenQueue}
              title={`播放列表（${props.queueCount}）`}
              aria-label="播放列表"
              className={iconBtn}
            >
              <QueueIcon width={17} height={17} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function stepOf(duration: number) {
  return duration > 0 ? Math.max(1, duration / 60) : 1;
}
