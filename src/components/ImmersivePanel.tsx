import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LyricLine, Playlist, RepeatMode, Track } from '../types';
import { QUALITY_LABEL, type AudioQuality } from '../store/useSettingsStore';
import { isOnlineSource, platformById } from '../services/platforms';
import { formatTime } from '../utils/format';
import { thumbCover } from '../utils/cover';
import { SeekBar } from './SeekBar';
import {
  CheckIcon,
  ChevronIcon,
  FullscreenExitIcon,
  FullscreenIcon,
  GripIcon,
  HeartIcon,
  HomeIcon,
  MusicIcon,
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
  SlidersIcon,
  StarIcon,
  VolumeIcon,
} from './Icons';

/* ============ 全屏页右侧信息卡 ============ */

const TABS = [
  { id: 'cover', name: '封面' },
  { id: 'lyric', name: '歌词' },
  { id: 'control', name: '控制' },
  { id: 'queue', name: '播放列表' },
  { id: 'quality', name: '音质' },
] as const;

type TabId = (typeof TABS)[number]['id'];

const repeatLabel: Record<RepeatMode, string> = {
  off: '顺序播放',
  all: '列表循环',
  one: '单曲循环',
};

export interface ImmersivePanelProps {
  track: Track | null;
  lines: LyricLine[] | null;
  activeIndex: number;
  queueTracks: Track[];
  queueIndex: number;
  favorite: boolean;
  isPlaying: boolean;
  volume: number;
  muted: boolean;
  repeat: RepeatMode;
  shuffle: boolean;
  quality: AudioQuality;
  playlists: Playlist[];
  onSeekLyric: (time: number) => void;
  onPickQueue: (index: number) => void;
  onToggleFavorite: () => void;
  onVolume: (value: number) => void;
  onToggleMute: () => void;
  onCycleRepeat: () => void;
  onToggleShuffle: () => void;
  onQuality: (quality: AudioQuality) => void;
  onAddToPlaylist: (playlistId: string) => void;
  onCreatePlaylist: () => void;
  onOpenSettings: () => void;
  onExit: () => void;
}

export function ImmersivePanel(props: ImmersivePanelProps) {
  const [tab, setTab] = useState<TabId>('cover');
  const tabIndex = Math.max(0, TABS.findIndex((item) => item.id === tab));
  const [starOpen, setStarOpen] = useState(false);
  // 信息卡可以收起来变成右侧的小胶囊，点一下再弹回来（记住上次的选择）
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem('annai.ui.immcard') !== 'closed';
    } catch {
      return true;
    }
  });
  const toggleOpen = () => {
    setOpen((value) => {
      const next = !value;
      try {
        localStorage.setItem('annai.ui.immcard', next ? 'open' : 'closed');
      } catch {
        /* 隐身模式下写不了就算了 */
      }
      return next;
    });
  };

  /* 伸缩动画用 WAAPI 驱动：起点终点都是确定的真实值，被打断或被环境冻结也不会卡在半路 */
  const cardRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLSpanElement | null>(null);
  const firstPaint = useRef(open);

  useLayoutEffect(() => {
    const card = cardRef.current;
    const knob = knobRef.current;
    const cardOpen = 'translateY(0) scale(1)';
    const cardClosed = 'translateY(18px) scale(0.94)';
    const knobOpen = 'translateX(4px)';
    const knobClosed = 'translateX(52px)';

    // 用「上一次的 open」判断：组件刚挂载时两者相等，直接静态呈现，不会进全屏时闪一下；
    // 只有用户真去点开关（值变了）才播动画。StrictMode 的双次调用也不会误播。
    if (firstPaint.current === open) return;
    firstPaint.current = open;

    if (card) {
      const anim = card.animate(
        [
          { transform: open ? cardClosed : cardOpen, opacity: open ? 0 : 1 },
          { transform: open ? cardOpen : cardClosed, opacity: open ? 1 : 0 },
        ],
        { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
      window.setTimeout(() => anim.cancel(), 520);
    }
    if (knob) {
      const anim = knob.animate(
        [
          { transform: open ? knobClosed : knobOpen },
          { transform: open ? knobOpen : knobClosed },
        ],
        { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
      window.setTimeout(() => anim.cancel(), 520);
    }
  }, [open]);
  const lyricRef = useRef<HTMLDivElement | null>(null);
  const queueRef = useRef<HTMLDivElement | null>(null);
  const { track } = props;

  // 歌词 / 队列跟随当前项滚动到中间
  useEffect(() => {
    if (tab !== 'lyric') return;
    const el = lyricRef.current?.querySelector('[data-active="true"]');
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [props.activeIndex, tab]);

  useEffect(() => {
    if (tab !== 'queue') return;
    const el = queueRef.current?.querySelector('[data-active="true"]');
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [props.queueIndex, tab]);

  // 换歌或切页时收起歌单浮层
  useEffect(() => {
    setStarOpen(false);
  }, [track?.id, tab]);

  const cover = track?.cover;

  const coverTab = (
    <div className="relative h-full w-full">
      {cover ? (
        <img src={cover} alt="" className="h-full w-full object-cover" draggable={false} />
      ) : (
        <div className="grid h-full w-full place-items-center text-ink-faint">
          <MusicIcon width={26} height={26} />
        </div>
      )}
      {props.isPlaying ? (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/25 to-transparent" />
      ) : null}
    </div>
  );

  const lyricTab = props.lines?.length ? (
    <div ref={lyricRef} className="thin-scroll h-full overflow-y-auto px-3 py-2">
      {props.lines.map((line, i) => (
        <button
          key={`${line.time}-${i}`}
          type="button"
          data-active={i === props.activeIndex ? 'true' : undefined}
          onClick={() => props.onSeekLyric(line.time)}
          className={`block w-full rounded-lg px-2 py-1.5 text-left text-[12.5px] leading-relaxed transition ${
            i === props.activeIndex
              ? 'bg-black/[0.05] font-semibold text-[var(--accent-ink)]'
              : 'text-ink-soft hover:bg-black/[0.035]'
          }`}
        >
          {line.text || '·'}
          {line.translation ? (
            <span className="mt-0.5 block text-[10.5px] font-normal text-ink-faint">
              {line.translation}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  ) : (
    <div className="grid h-full place-items-center text-[11.5px] text-ink-faint">这首歌还没有歌词</div>
  );

  const controlTab = (
    <div className="flex h-full flex-col justify-center gap-3.5 px-3.5">
      <div>
        <p className="text-[10px] tracking-[0.2em] text-ink-faint">音量</p>
        <div className="mt-1.5 flex items-center gap-2">
          <button
            type="button"
            onClick={props.onToggleMute}
            aria-label={props.muted ? '取消静音' : '静音'}
            className="rounded-full p-1 text-ink-faint transition hover:text-ink"
          >
            {props.muted || props.volume === 0 ? (
              <MuteIcon width={15} height={15} />
            ) : (
              <VolumeIcon width={15} height={15} />
            )}
          </button>
          <div className="min-w-0 flex-1">
            <SeekBar
              value={props.muted ? 0 : props.volume}
              max={1}
              onCommit={props.onVolume}
              label="音量"
              compact
            />
          </div>
          <span className="numeric w-8 shrink-0 text-right text-[10px] tabular-nums text-ink-faint">
            {Math.round((props.muted ? 0 : props.volume) * 100)}%
          </span>
        </div>
      </div>

      <div>
        <p className="text-[10px] tracking-[0.2em] text-ink-faint">播放模式</p>
        <div className="mt-1.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={props.onCycleRepeat}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-[11px] transition ${
              props.repeat === 'off'
                ? 'border-black/10 bg-white/70 text-ink-soft'
                : 'border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-[color-mix(in_srgb,var(--accent)_14%,white)] text-[var(--accent-ink)]'
            }`}
          >
            {props.repeat === 'one' ? (
              <RepeatOneIcon width={13} height={13} />
            ) : (
              <RepeatIcon width={13} height={13} />
            )}
            {repeatLabel[props.repeat]}
          </button>
          <button
            type="button"
            onClick={props.onToggleShuffle}
            aria-pressed={props.shuffle}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-[11px] transition ${
              props.shuffle
                ? 'border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-[color-mix(in_srgb,var(--accent)_14%,white)] text-[var(--accent-ink)]'
                : 'border-black/10 bg-white/70 text-ink-soft'
            }`}
          >
            <ShuffleIcon width={13} height={13} />
            随机{props.shuffle ? '开' : '关'}
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-xl border border-black/[0.08] bg-white/60 px-2.5 py-1.5">
        <span className="text-[10.5px] text-ink-faint">队列</span>
        <span className="numeric text-[11px] tabular-nums text-ink-soft">
          {props.queueIndex >= 0 ? props.queueIndex + 1 : 0} / {props.queueTracks.length}
        </span>
      </div>
    </div>
  );

  const queueTab = props.queueTracks.length ? (
    <div ref={queueRef} className="thin-scroll h-full overflow-y-auto px-2 py-1.5">
      {props.queueTracks.map((item, i) => (
        <button
          key={`${item.id}-${i}`}
          type="button"
          data-active={i === props.queueIndex ? 'true' : undefined}
          onClick={() => props.onPickQueue(i)}
          className={`group flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition ${
            i === props.queueIndex ? 'bg-black/[0.055]' : 'hover:bg-black/[0.035]'
          }`}
        >
          <span className="numeric w-3.5 shrink-0 text-center text-[9.5px] tabular-nums text-ink-faint">
            {i === props.queueIndex ? '♪' : i + 1}
          </span>
          <span
            className={`relative block h-8 w-8 shrink-0 overflow-hidden rounded-md bg-black/[0.06] transition ${
              i === props.queueIndex ? 'ring-1 ring-[color-mix(in_srgb,var(--accent)_45%,transparent)]' : ''
            }`}
          >
            {thumbCover(item.cover, 96) ? (
              <img
                src={thumbCover(item.cover, 96)}
                alt=""
                loading="lazy"
                decoding="async"
                draggable={false}
                className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.06]"
              />
            ) : (
              <span className="grid h-full w-full place-items-center text-ink-faint">
                <MusicIcon width={13} height={13} />
              </span>
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span
              className={`block truncate text-[11.5px] ${
                i === props.queueIndex ? 'font-semibold text-[var(--accent-ink)]' : 'text-ink'
              }`}
            >
              {item.title}
            </span>
            <span className="block truncate text-[10px] text-ink-faint">{item.artist}</span>
          </span>
        </button>
      ))}
    </div>
  ) : (
    <div className="grid h-full place-items-center text-[11.5px] text-ink-faint">播放队列是空的</div>
  );

  const qualityTab = (
    <div className="flex h-full flex-col justify-center gap-1.5 px-3">
      {(Object.keys(QUALITY_LABEL) as AudioQuality[]).map((q) => (
        <button
          key={q}
          type="button"
          onClick={() => props.onQuality(q)}
          className={`flex items-center justify-between rounded-xl border px-2.5 py-2 text-[11.5px] transition ${
            props.quality === q
              ? 'border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-[color-mix(in_srgb,var(--accent)_12%,white)] text-[var(--accent-ink)]'
              : 'border-black/[0.08] bg-white/60 text-ink-soft hover:bg-white'
          }`}
        >
          <span className="flex items-center gap-1.5">
            {QUALITY_LABEL[q]}
            {props.quality === q ? <CheckIcon width={13} height={13} /> : null}
          </span>
          <span className="numeric text-[10px] tabular-nums text-ink-faint">
            {q === 'standard' ? '128k' : q === 'higher' ? '192k' : '320k'}
          </span>
        </button>
      ))}
      <p className="mt-1 px-1 text-[10px] leading-relaxed text-ink-faint">
        换档会重新取流，当前这首从头播放
      </p>
    </div>
  );

  return (
    <div className="pointer-events-none fixed bottom-[max(22px,env(safe-area-inset-bottom))] right-4 z-30 hidden xl:block">
      {/* 信息卡：浮在歌词上方，开着 / 收起都不改变歌词排版 */}
      <div
        ref={cardRef}
        aria-hidden={!open}
        className={`panel absolute bottom-[calc(100%+12px)] right-[calc(100%+12px)] w-[332px] rounded-[26px] p-3 ${
          open ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
        style={{
          position: 'absolute',
          transform: open ? 'translateY(0) scale(1)' : 'translateY(18px) scale(0.94)',
          opacity: open ? 1 : 0,
        }}
      >
        <div className="relative h-[232px] overflow-hidden rounded-[18px] bg-black/[0.055]">
          {starOpen ? (
            <div className="thin-scroll h-full overflow-y-auto px-2 py-1.5">
              <p className="px-2 py-1 text-[10px] tracking-[0.18em] text-ink-faint">收藏到歌单</p>
              {props.playlists.length ? (
                props.playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      props.onAddToPlaylist(pl.id);
                      setStarOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11.5px] text-ink-soft transition hover:bg-black/[0.05]"
                  >
                    <span className="truncate">{pl.name}</span>
                    <span className="numeric shrink-0 text-[10px] tabular-nums text-ink-faint">
                      {pl.trackIds.length}
                    </span>
                  </button>
                ))
              ) : (
                <p className="px-2 py-1.5 text-[10.5px] leading-relaxed text-ink-faint">还没有本地歌单</p>
              )}
              <button
                type="button"
                onClick={() => {
                  props.onCreatePlaylist();
                  setStarOpen(false);
                }}
                className="mt-1 flex w-full items-center justify-center rounded-lg bg-black/[0.06] px-2 py-1.5 text-[11px] text-ink transition hover:bg-black/[0.1]"
              >
                新建「我的收藏」并加入
              </button>
            </div>
          ) : null}
          <div key={tab} className="tab-swap h-full">
            {!starOpen && tab === 'cover' ? coverTab : null}
            {!starOpen && tab === 'lyric' ? lyricTab : null}
            {!starOpen && tab === 'control' ? controlTab : null}
            {!starOpen && tab === 'queue' ? queueTab : null}
            {!starOpen && tab === 'quality' ? qualityTab : null}
          </div>
        </div>

        <div className="mt-3 px-1">
          <p className="truncate text-[17px] font-semibold leading-tight text-ink">
            {track?.title || '还没有选择歌曲'}
          </p>
          <p className="mt-1 truncate text-[11.5px] text-ink-soft">
            {track ? track.artist || '未知歌手' : '从左边挑一首开始'}
            {track?.album ? ` / ${track.album}` : ''}
          </p>
          <p className="mt-0.5 truncate text-[10.5px] text-ink-faint">
            {track
              ? `${formatTime(track.duration || 0)} · ${QUALITY_LABEL[props.quality]}音质 · ${
                  isOnlineSource(track.source) ? platformById(track.source).name : '本地'
                }`
              : '连接在线平台后自动同步歌词与封面'}
          </p>
        </div>

        <div className="relative mt-2.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={props.onToggleFavorite}
            disabled={!track}
            aria-label={props.favorite ? '取消喜欢' : '喜欢'}
            className={`grid h-8 w-8 place-items-center rounded-full border transition disabled:opacity-35 ${
              props.favorite
                ? 'border-rose-200 bg-rose-50 text-rose-500'
                : 'border-black/[0.08] bg-white/70 text-ink-faint hover:text-ink'
            }`}
          >
            <HeartIcon filled={props.favorite} width={14} height={14} />
          </button>

          <button
            type="button"
            onClick={() => setStarOpen((v) => !v)}
            disabled={!track}
            aria-label="收藏到歌单"
            className={`grid h-8 w-8 place-items-center rounded-full border transition disabled:opacity-35 ${
              starOpen
                ? 'border-black/[0.14] bg-white text-ink'
                : 'border-black/[0.08] bg-white/70 text-ink-faint hover:text-ink'
            }`}
          >
            <StarIcon width={14} height={14} />
          </button>

          <span className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full border border-black/[0.08] bg-white/60 px-2.5 py-1.5 text-[10.5px] text-ink-soft">
            <MusicIcon width={12} height={12} className="shrink-0 text-ink-faint" />
            <span className="truncate">{track?.album || '暂无专辑信息'}</span>
          </span>

          <button
            type="button"
            onClick={props.onExit}
            aria-label="回到主页"
            title="回到主页"
            className="grid h-8 w-8 place-items-center rounded-full border border-black/[0.08] bg-white/70 text-ink-faint transition hover:text-ink"
          >
            <HomeIcon width={14} height={14} />
          </button>
          <button
            type="button"
            onClick={props.onOpenSettings}
            aria-label="打开设置"
            title="设置"
            className="grid h-8 w-8 place-items-center rounded-full border border-black/[0.08] bg-white/70 text-ink-faint transition hover:text-ink"
          >
            <SettingsIcon width={14} height={14} />
          </button>

        </div>

        <div className="relative mt-2.5 flex items-center gap-0.5 rounded-full bg-black/[0.045] p-1">
          {/* 白色滑块：跟着当前 tab 平移过去，而不是原地跳 */}
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-1 left-1 rounded-full bg-white shadow-[0_2px_8px_-4px_rgba(30,24,16,0.4)] transition-transform duration-[380ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
            style={{
              width: `calc((100% - 16px) / ${TABS.length})`,
              transform: `translateX(calc(${tabIndex} * 100% + ${tabIndex * 2}px))`,
            }}
          />
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={tab === item.id}
              onClick={() => {
                setTab(item.id);
                setStarOpen(false);
              }}
              className={`relative flex-1 rounded-full px-1 py-1.5 text-[10.5px] transition-colors duration-200 ${
                tab === item.id ? 'font-medium text-ink' : 'text-ink-faint hover:text-ink-soft'
              }`}
            >
              {item.name}
            </button>
          ))}
        </div>
      </div>

      {/* 伸缩开关：收起时是右侧胶囊，点一下弹出信息卡；展开时滑块滑到左边变成「收回」箭头 */}
      <button
        type="button"
        onClick={toggleOpen}
        aria-expanded={open}
        aria-label={open ? '收起歌曲信息' : '展开歌曲信息'}
        title={open ? '收起歌曲信息' : '展开歌曲信息'}
        className="pointer-events-auto relative block h-14 w-[104px] rounded-full border border-white/90 bg-white/62 shadow-[0_18px_40px_-26px_rgba(34,26,16,0.65),inset_0_1px_0_rgba(255,255,255,0.8)] transition-colors duration-300 hover:bg-white/80"
      >
        <span
          className="absolute left-1/2 top-1/2 -translate-x-[26px] -translate-y-1/2 text-ink-faint/55 transition-opacity duration-300"
          style={{ opacity: open ? 0 : 1 }}
        >
          <GripIcon width={16} height={16} />
        </span>
        <span
          ref={knobRef}
          className="absolute left-0 top-1 grid h-12 w-12 place-items-center rounded-full bg-white text-ink shadow-[0_8px_18px_-10px_rgba(34,26,16,0.55),inset_0_1px_0_rgba(255,255,255,0.9)]"
          style={{ transform: `translateX(${open ? 4 : 52}px)` }}
        >
          {open ? <ChevronIcon width={16} height={16} /> : <SlidersIcon width={16} height={16} />}
        </span>
      </button>
    </div>
  );
}

/* ============ 全屏页底部紧凑播放条 ============ */

export interface ImmersiveDockProps {
  title: string;
  isPlaying: boolean;
  hasTrack: boolean;
  position: number;
  duration: number;
  shuffle: boolean;
  queueCount: number;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onToggleShuffle: () => void;
  onOpenQueue: () => void;
  /** 是否已进入整页全屏，用来切换「全屏 / 缩回」图标 */
  fullscreen: boolean;
  onToggleFull: () => void;
}

export function ImmersiveDock(props: ImmersiveDockProps) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(18px,env(safe-area-inset-bottom))]">
      <div
        className={`dock pointer-events-auto flex w-[min(92vw,720px)] items-center gap-3 rounded-[26px] px-2.5 py-2 ${
          props.isPlaying && props.hasTrack ? 'is-playing' : ''
        }`}
      >
        <button
          type="button"
          onClick={props.onToggle}
          disabled={!props.hasTrack}
          aria-label={props.isPlaying ? '暂停' : '播放'}
          className="dock-play grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink text-white shadow-[0_10px_24px_-14px_rgba(0,0,0,0.9)] transition hover:scale-105 active:scale-95 disabled:opacity-30"
        >
          {props.isPlaying ? <PauseIcon width={18} height={18} /> : <PlayIcon width={18} height={18} />}
        </button>

        <div className="min-w-0 flex-1">
          <p className="truncate text-center text-[12px] font-medium text-ink">
            {props.title || '还没有选择歌曲'}
          </p>
          <div className="mt-1 flex items-center gap-2">
            <span className="numeric w-8 shrink-0 text-right text-[9.5px] tabular-nums text-ink-faint">
              {formatTime(props.position)}
            </span>
            <div className="min-w-0 flex-1">
              <SeekBar
                value={props.position}
                max={props.duration || 0}
                onCommit={props.onSeek}
                label="播放进度"
              />
            </div>
            <span className="numeric w-8 shrink-0 text-[9.5px] tabular-nums text-ink-faint">
              {formatTime(props.duration)}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={props.onToggleShuffle}
            aria-pressed={props.shuffle}
            aria-label="随机播放"
            className={`hidden rounded-full p-2 transition sm:block ${
              props.shuffle ? 'text-[var(--accent-ink)]' : 'text-ink-faint hover:text-ink'
            }`}
          >
            <ShuffleIcon width={14} height={14} />
          </button>
          <button
            type="button"
            onClick={props.onPrev}
            disabled={!props.hasTrack}
            aria-label="上一首"
            className="dock-btn rounded-full p-2 text-ink-soft transition hover:text-ink disabled:opacity-30"
          >
            <PrevIcon width={15} height={15} />
          </button>
          <button
            type="button"
            onClick={props.onNext}
            disabled={!props.hasTrack}
            aria-label="下一首"
            className="dock-btn rounded-full p-2 text-ink-soft transition hover:text-ink disabled:opacity-30"
          >
            <NextIcon width={15} height={15} />
          </button>
          <button
            type="button"
            onClick={props.onToggleFull}
            aria-label={props.fullscreen ? '退出全屏' : '全屏'}
            title={props.fullscreen ? '退出全屏（F11 / Esc）' : '全屏（F11）'}
            className="dock-btn hidden rounded-full p-2 text-ink-faint transition hover:text-ink sm:block"
          >
            {props.fullscreen ? (
              <FullscreenExitIcon width={15} height={15} />
            ) : (
              <FullscreenIcon width={15} height={15} />
            )}
          </button>
          <button
            type="button"
            onClick={props.onOpenQueue}
            aria-label={`播放队列（${props.queueCount}）`}
            title="播放队列"
            className="dock-btn rounded-full p-2 text-ink-faint transition hover:text-ink"
          >
            <QueueIcon width={15} height={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

