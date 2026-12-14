import { useLayoutEffect, useRef } from 'react';
import type { RepeatMode } from '../types';
import type { CoverRect } from './CoverZoom';
import { formatTime } from '../utils/format';
import {
  ExpandIcon,
  HeartIcon,
  MuteIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  QueueIcon,
  RepeatIcon,
  RepeatOneIcon,
  SettingsIcon,
  ShuffleIcon,
  VolumeIcon,
} from './Icons';
import { SeekBar } from './SeekBar';

interface PlayerBarProps {
  cover?: string;
  title: string;
  artist: string;
  duration: number;
  position: number;
  isPlaying: boolean;
  /** 正在解析或缓冲音频 */
  busy?: boolean;
  /** 播放失败信息；存在时显示重试入口 */
  error?: string | null;
  onRetry?: () => void;
  hasTrack: boolean;
  volume: number;
  muted: boolean;
  repeat: RepeatMode;
  shuffle: boolean;
  favorite: boolean;

  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onVolume: (value: number) => void;
  onToggleMute: () => void;
  onCycleRepeat: () => void;
  onToggleShuffle: () => void;
  onToggleFavorite: () => void;
  onOpenSettings: () => void;
  onOpenQueue: () => void;
  onOpenLibrary: () => void;
  /** 点击封面进入全屏歌词；传入封面当前屏幕矩形用于放大过渡 */
  onOpenLyrics: (rect?: CoverRect) => void;
  /** 紧凑模式：收起音量和收藏 */
  compact?: boolean;
  /** 宽屏下让播放条和主内容区对齐：open=左侧栏展开，closed=收起，none=不对齐（沉浸模式） */
  dockInset?: 'open' | 'closed' | 'none';
}

const repeatLabel: Record<RepeatMode, string> = {
  off: '顺序播放',
  all: '列表循环',
  one: '单曲循环',
};

export function PlayerBar(props: PlayerBarProps) {
  const { cover, title, artist, duration, position, isPlaying, hasTrack, volume, muted, repeat, shuffle } =
    props;
  const compact = Boolean(props.compact);

  /* 播放条让位动画用 WAAPI 驱动：
     一旦被打断（比如进出沉浸模式让 footer 重建），下一帧仍以真实计算值为准，
     不会像 CSS transition 那样卡在旧值上把左侧歌单挡住 */
  const footRef = useRef<HTMLElement | null>(null);
  const lastPad = useRef<{ left: string; right: string } | null>(null);
  const padAnim = useRef<Animation | null>(null);
  const padTimer = useRef<number | null>(null);
  const inset = props.dockInset ?? 'none';

  useLayoutEffect(() => {
    const el = footRef.current;
    if (!el) return;
    const style = getComputedStyle(el);
    const next = { left: style.paddingLeft, right: style.paddingRight };
    const prev = lastPad.current;
    lastPad.current = next;
    if (!prev || (prev.left === next.left && prev.right === next.right)) return;

    padAnim.current?.cancel();
    if (padTimer.current) window.clearTimeout(padTimer.current);
    padAnim.current = el.animate(
      [
        { paddingLeft: prev.left, paddingRight: prev.right },
        { paddingLeft: next.left, paddingRight: next.right },
      ],
      { duration: 440, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
    // 兜底：万一动画因环境原因停在起点（内置浏览器会冻结动画时间轴），按时收尾回到真实值
    padTimer.current = window.setTimeout(() => {
      padAnim.current?.cancel();
      padAnim.current = null;
    }, 520);
  }, [inset]);

  return (
    <footer
      ref={footRef}
      data-inset={inset}
      className="dock-footer pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[max(14px,env(safe-area-inset-bottom))] max-sm:bottom-[calc(82px+env(safe-area-inset-bottom))] max-sm:pb-0"
    >
      <div
        className={`dock pointer-events-auto flex w-full max-w-[880px] flex-wrap items-center gap-2 rounded-[22px] px-2 py-2 sm:flex-nowrap sm:gap-3 sm:rounded-[26px] sm:px-3 sm:py-2.5 ${
          isPlaying && hasTrack ? 'is-playing' : ''
        }`}
      >
        {/* 左：封面 + 曲目 */}
        <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:w-[180px] sm:flex-none lg:w-[196px]">
          <button
            type="button"
            onClick={(event) => {
              const el = event.currentTarget;
              const rect = el.getBoundingClientRect();
              // 播放中封面带 scale 呼吸动画，getBoundingClientRect 会带上这层放大，
              // 用 offsetWidth/Height 取未缩放的布局框，缩回时才不会和真实封面错位。
              const w = el.offsetWidth || rect.width;
              const h = el.offsetHeight || rect.height;
              props.onOpenLyrics({
                x: rect.left + (rect.width - w) / 2,
                y: rect.top + (rect.height - h) / 2,
                width: w,
                height: h,
              });
            }}
            className="dock-cover group relative h-11 w-11 shrink-0 overflow-hidden rounded-[14px] bg-black/[0.06]"
            aria-label="进入全屏歌词"
            title="点击查看全屏歌词"
          >
            {cover ? (
              <img src={cover} alt="" className="h-full w-full object-cover" draggable={false} />
            ) : (
              <span className="grid h-full w-full place-items-center text-ink-faint">
                <QueueIcon width={16} height={16} />
              </span>
            )}
            {isPlaying && hasTrack ? (
              <span className="absolute inset-0 ring-1 ring-inset ring-white/40" />
            ) : null}
            <span className="absolute inset-0 grid place-items-center bg-black/40 text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100">
              <ExpandIcon width={14} height={14} />
            </span>
          </button>

          <div key={`${title}-${artist}`} className="dock-track-meta min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-medium text-ink">
              {title || '还没有选择歌曲'}
            </p>
            {props.error ? (
              <button
                type="button"
                onClick={props.onRetry}
                title={props.error}
                className="block max-w-full truncate text-left text-[10.5px] text-rose-600 transition hover:text-rose-700"
              >
                加载失败 · 点击重试
              </button>
            ) : props.busy ? (
              <p className="truncate text-[10.5px] text-[var(--accent-ink)]">正在准备音频…</p>
            ) : (
              <p className="truncate text-[10.5px] text-ink-faint">{artist || '选一首歌开始'}</p>
            )}
          </div>

          <button
            type="button"
            onClick={props.onToggleFavorite}
            disabled={!hasTrack}
            aria-label={props.favorite ? '取消收藏' : '收藏'}
            className={`shrink-0 rounded-full p-1.5 transition ${
              compact ? 'hidden' : 'hidden md:block'
            } ${
              props.favorite ? 'text-rose-500' : 'text-ink-faint hover:text-ink'
            } disabled:opacity-30`}
          >
            <HeartIcon filled={props.favorite} width={15} height={15} />
          </button>
        </div>

        {/* 中：控制 + 进度 */}
        <div className="flex shrink-0 flex-col items-center justify-center gap-1 sm:min-w-0 sm:flex-1">
          <div className="flex items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={props.onToggleShuffle}
              aria-pressed={shuffle}
              aria-label="随机播放"
              className={`hidden rounded-full p-2 transition sm:block ${
                shuffle ? 'text-[var(--accent-ink)]' : 'text-ink-faint hover:text-ink'
              }`}
            >
              <ShuffleIcon width={15} height={15} />
            </button>
            <button
              type="button"
              onClick={props.onPrev}
              disabled={!hasTrack}
              aria-label="上一首"
              className="dock-btn rounded-full p-2 text-ink-soft transition hover:text-ink disabled:opacity-30"
            >
              <PrevIcon width={16} height={16} />
            </button>
            <button
              type="button"
              onClick={props.onToggle}
              disabled={!hasTrack}
              aria-label={props.busy ? '正在加载音频' : isPlaying ? '暂停' : '播放'}
              aria-busy={props.busy}
              className="dock-play mx-0.5 grid h-10 w-10 place-items-center rounded-full bg-ink text-white shadow-[0_10px_24px_-14px_rgba(0,0,0,0.9)] transition hover:scale-105 active:scale-95 disabled:opacity-30"
            >
              {props.busy ? <span className="player-spinner" aria-hidden="true" /> : isPlaying ? <PauseIcon width={17} height={17} /> : <PlayIcon width={17} height={17} />}
            </button>
            <button
              type="button"
              onClick={props.onNext}
              disabled={!hasTrack}
              aria-label="下一首"
              className="dock-btn rounded-full p-2 text-ink-soft transition hover:text-ink disabled:opacity-30"
            >
              <NextIcon width={16} height={16} />
            </button>
            <button
              type="button"
              onClick={props.onCycleRepeat}
              aria-label={repeatLabel[repeat]}
              title={repeatLabel[repeat]}
              className={`hidden rounded-full p-2 transition sm:block ${
                repeat !== 'off' ? 'text-[var(--accent-ink)]' : 'text-ink-faint hover:text-ink'
              }`}
            >
              {repeat === 'one' ? (
                <RepeatOneIcon width={15} height={15} />
              ) : (
                <RepeatIcon width={15} height={15} />
              )}
            </button>
          </div>

          <div className="hidden w-full max-w-[430px] items-center gap-2 sm:flex">
            <span className="numeric w-8 shrink-0 text-right text-[10px] tabular-nums text-ink-faint">
              {formatTime(position)}
            </span>
            <div className="min-w-0 flex-1">
              <SeekBar value={position} max={duration || 0} onCommit={props.onSeek} label="播放进度" />
            </div>
            <span className="numeric w-8 shrink-0 text-[10px] tabular-nums text-ink-faint">
              {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* 右：音量 + 面板入口 */}
        <div className="flex shrink-0 items-center justify-end gap-1 sm:w-auto lg:w-[196px]">
          <div className={`dock-vol items-center gap-1 rounded-full px-1.5 py-1 ${compact ? 'hidden' : 'hidden lg:flex'}`}>
            <button
              type="button"
              onClick={props.onToggleMute}
              aria-label={muted ? '取消静音' : '静音'}
              className="rounded-full p-1 text-ink-faint transition hover:text-ink"
            >
              {muted || volume === 0 ? (
                <MuteIcon width={15} height={15} />
              ) : (
                <VolumeIcon width={15} height={15} />
              )}
            </button>
            <div className="w-[74px]">
              <SeekBar
                value={muted ? 0 : volume}
                max={1}
                onCommit={props.onVolume}
                label="音量"
                compact
              />
            </div>
          </div>
          <button
            type="button"
            onClick={props.onOpenQueue}
            aria-label="播放队列"
            className="dock-btn rounded-full p-2 text-ink-faint transition hover:text-ink max-sm:hidden xl:hidden"
          >
            <QueueIcon width={16} height={16} />
          </button>
          <button
            type="button"
            onClick={props.onOpenSettings}
            aria-label="播放设置"
            className="dock-btn rounded-full p-2 text-ink-faint transition hover:text-ink max-sm:hidden"
          >
            <SettingsIcon width={16} height={16} />
          </button>
        </div>

        {/* 手机：单独一行放进度，桌面端隐藏 */}
        <div className="flex w-full basis-full items-center gap-2 px-1 sm:hidden">
          <span className="numeric w-8 shrink-0 text-[9.5px] tabular-nums text-ink-faint">
            {formatTime(position)}
          </span>
          <div className="min-w-0 flex-1">
            <SeekBar value={position} max={duration || 0} onCommit={props.onSeek} label="播放进度" />
          </div>
          <span className="numeric w-8 shrink-0 text-[9.5px] tabular-nums text-ink-faint">
            {formatTime(duration)}
          </span>
        </div>
      </div>
    </footer>
  );
}