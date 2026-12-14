import { useEffect, useMemo, useRef, useState } from 'react';
import { useAccountStore } from '../store/useAccountStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useSettingsStore } from '../store/useSettingsStore';
import type { Track } from '../types';
import { formatTime } from '../utils/format';
import { thumbCover } from '../utils/cover';
import { ChevronIcon, CloseIcon, GripIcon, HeartIcon, MusicIcon, QueueIcon, SearchIcon } from './Icons';

interface QueuePanelProps {
  onClose?: () => void;
  className?: string;
}

interface Row {
  track: Track;
  /** 在完整队列里的下标，拖拽 / 删除都用它 */
  qi: number;
}

/** 队列里只需要 36px 的小图，别让 800×800 的原图把长列表拖死 */
function thumbUrl(cover?: string) {
  return thumbCover(cover, 96);
}

export function QueuePanel({ onClose, className }: QueuePanelProps) {
  const queue = usePlayerStore((s) => s.queue);
  const index = usePlayerStore((s) => s.index);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const tracks = useLibraryStore((s) => s.tracks);
  const favorites = useLibraryStore((s) => s.favorites);

  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [awayFromCurrent, setAwayFromCurrent] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLLIElement>(null);

  /* 963 首的队列：用 Map 一次性建索引，避免每行都去 find 一遍曲库 */
  const all = useMemo(() => {
    const byId = new Map<string, Track>();
    for (const t of tracks) byId.set(t.id, t);
    const rows: Row[] = [];
    queue.forEach((id, qi) => {
      const track = byId.get(id);
      if (track) rows.push({ track, qi });
    });
    return rows;
  }, [queue, tracks]);

  const total = useMemo(() => all.reduce((sum, r) => sum + (r.track.duration || 0), 0), [all]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(({ track }) =>
      `${track.title} ${track.artist} ${track.album ?? ''}`.toLowerCase().includes(q),
    );
  }, [all, query]);

  const favSet = useMemo(() => new Set(favorites), [favorites]);

  /* 打开面板时直接定位到正在播放的那首 */
  useEffect(() => {
    const el = activeRef.current;
    if (el) el.scrollIntoView({ block: 'center' });
  }, []);

  /* 「清空」是破坏性操作：点一下变成二次确认，3 秒后自动收回 */
  useEffect(() => {
    if (!confirmClear) return;
    const timer = window.setTimeout(() => setConfirmClear(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmClear]);

  const checkAway = () => {
    const el = activeRef.current;
    const box = listRef.current;
    if (!el || !box) return;
    const er = el.getBoundingClientRect();
    const br = box.getBoundingClientRect();
    setAwayFromCurrent(er.bottom < br.top + 8 || er.top > br.bottom - 8);
  };

  const jumpToCurrent = () => {
    activeRef.current?.scrollIntoView({ block: 'center' });
    setAwayFromCurrent(false);
  };

  return (
    <aside className={`flex h-full min-h-0 flex-col ${className ?? ''}`}>
      <header className="flex items-center justify-between gap-2 px-4 pt-5 pb-2.5">
        <p className="flex min-w-0 items-center gap-2 text-[12px] tracking-[0.16em] text-ink-soft">
          <QueueIcon width={15} height={15} />
          播放队列
          <span className="numeric rounded-full bg-black/[0.055] px-1.5 text-[10px] text-ink-faint">
            {all.length}
          </span>
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {all.length ? (
            <button
              type="button"
              onClick={() => {
                if (!confirmClear && useSettingsStore.getState().confirmClear) {
                  setConfirmClear(true);
                  return;
                }
                usePlayerStore.getState().clearQueue();
                setConfirmClear(false);
              }}
              className={`rounded-full px-2 py-1 text-[10.5px] transition ${
                confirmClear
                  ? 'bg-rose-500/10 font-medium text-rose-500'
                  : 'text-ink-faint hover:text-ink'
              }`}
            >
              {confirmClear ? '确认清空？' : '清空'}
            </button>
          ) : null}
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-1.5 text-ink-faint hover:text-ink xl:hidden"
              aria-label="关闭队列"
            >
              <CloseIcon width={16} height={16} />
            </button>
          ) : null}
        </div>
      </header>

      <div className="px-3">
        <label className="queue-search">
          <SearchIcon width={13} height={13} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="在队列里搜歌名、歌手"
            className="min-w-0 flex-1 bg-transparent text-[11.5px] text-ink outline-none placeholder:text-ink-faint"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="清空搜索"
              className="shrink-0 rounded-full p-0.5 text-ink-faint transition hover:text-ink"
            >
              <CloseIcon width={11} height={11} />
            </button>
          ) : null}
        </label>
        <p className="numeric mt-1.5 flex items-center gap-1.5 px-1 text-[10px] tracking-wide text-ink-faint">
          {query ? (
            <>
              找到 {rows.length} 首 <span className="opacity-40">/</span> 共 {all.length} 首
            </>
          ) : (
            <>
              {all.length} 首 <span className="opacity-40">·</span> {formatTime(total)}
              {all.length > 1 ? <span className="ml-1 opacity-60">· 可拖拽排序</span> : null}
            </>
          )}
        </p>
      </div>

      <div
        ref={listRef}
        onScroll={checkAway}
        className="thin-scroll relative mt-2 min-h-0 flex-1 overflow-y-auto px-2 pb-8"
      >
        {all.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-black/[0.04] text-ink-faint">
              <MusicIcon width={18} height={18} />
            </span>
            <p className="text-[12.5px] font-medium text-ink-soft">队列是空的</p>
            <p className="text-[11px] leading-relaxed text-ink-faint">
              在歌单里点一首歌，后面的曲目会自动排进来。
            </p>
          </div>
        ) : rows.length === 0 ? (
          <p className="px-6 py-10 text-center text-[11.5px] leading-relaxed text-ink-faint">
            队列里没有匹配「{query}」的歌。
          </p>
        ) : (
          <ul className="space-y-1">
            {rows.map(({ track, qi }) => {
              const active = qi === index;
              const favorite = favSet.has(track.id);
              return (
                <li
                  key={`${track.id}-${qi}`}
                  ref={active ? activeRef : undefined}
                  draggable={!query}
                  onDragStart={(event) => {
                    if (query) return;
                    setDragFrom(qi);
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', String(qi));
                  }}
                  onDragEnd={() => {
                    setDragFrom(null);
                    setDragOver(null);
                  }}
                  onDragOver={(event) => {
                    if (dragFrom === null || dragFrom === qi) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    setDragOver(qi);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const raw = dragFrom ?? Number(event.dataTransfer.getData('text/plain'));
                    if (Number.isFinite(raw) && raw !== qi) {
                      usePlayerStore.getState().moveInQueue(raw, qi);
                    }
                    setDragFrom(null);
                    setDragOver(null);
                  }}
                  className={`queue-row group ${active ? 'is-active' : ''} ${
                    dragFrom === qi ? 'is-drag' : ''
                  } ${dragOver === qi ? 'is-over' : ''}`}
                >
                  <span className="queue-grip" aria-hidden="true">
                    <GripIcon width={11} height={11} />
                  </span>

                  <span className="queue-idx numeric">
                    {active && isPlaying ? (
                      <span className="queue-eq" aria-label="正在播放">
                        <span />
                        <span />
                        <span />
                      </span>
                    ) : (
                      String(qi + 1).padStart(2, '0')
                    )}
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      if (!useAccountStore.getState().account) {
                        usePlayerStore.getState().pushNotice('请先登录网易云');
                        return;
                      }
                      usePlayerStore.getState().playIds(queue, track.id);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    {track.cover ? (
                      <img
                        src={thumbUrl(track.cover)}
                        alt=""
                        decoding="async"
                        className="queue-cover"
                      />
                    ) : (
                      <span className="queue-cover grid place-items-center text-ink/25">
                        <MusicIcon width={14} height={14} />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[12.5px] ${active ? 'font-medium text-ink' : 'text-ink-soft'}`}>
                        {track.title}
                      </span>
                      <span className="block truncate text-[10.5px] text-ink-faint">{track.artist}</span>
                    </span>
                  </button>

                  <span className="queue-dur numeric shrink-0 text-[10px] text-ink-faint">
                    {track.duration ? formatTime(track.duration) : '--:--'}
                  </span>

                  <span className="queue-actions">
                    <button
                      type="button"
                      onClick={() => useLibraryStore.getState().toggleFavorite(track.id)}
                      aria-label={favorite ? '取消收藏' : '收藏'}
                      className={`rounded-full p-1 transition hover:bg-white/70 ${
                        favorite ? 'text-rose-500' : 'text-ink/35 hover:text-ink/70'
                      }`}
                    >
                      <HeartIcon width={12} height={12} filled={favorite} />
                    </button>
                    <button
                      type="button"
                      onClick={() => usePlayerStore.getState().removeFromQueue(qi)}
                      aria-label="从队列移除"
                      className="rounded-full p-1 text-ink/35 transition hover:bg-white/70 hover:text-ink/70"
                    >
                      <CloseIcon width={12} height={12} />
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        {awayFromCurrent && rows.length ? (
          <button type="button" onClick={jumpToCurrent} className="queue-jump">
            <ChevronIcon width={11} height={11} />
            回到正在播放
          </button>
        ) : null}
      </div>
    </aside>
  );
}