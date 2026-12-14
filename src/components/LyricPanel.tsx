import type { CSSProperties, ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { LyricLine, LyricPreset, Track } from '../types';
import { isOnlineSource } from '../services/platforms';
import { LyricsStage } from './LyricsStage';
import { MusicIcon, SearchIcon } from './Icons';

interface LyricPanelProps {
  track: Track | null;
  lines: LyricLine[] | null;
  activeIndex: number;
  /** 歌词时间偏移（用户微调 + LRC offset），秒 */
  timeOffset: number;
  preset: LyricPreset;
  wordByWord: boolean;
  onSeek: (seconds: number) => void;
  onBrowse: () => void;
  /** 没有在播歌曲时，用这块内容顶替原来的空状态（例如首页精选） */
  emptyState?: ReactNode;
  className?: string;
}

export function LyricPanel({
  track,
  lines,
  activeIndex,
  timeOffset,
  preset,
  wordByWord,
  onSeek,
  onBrowse,
  emptyState,
  className,
}: LyricPanelProps) {
  const hasLyrics = Boolean(lines && lines.length);
  const fetching = Boolean(isOnlineSource(track?.source) && track?.source !== 'spotify' && !track?.lrcText);
  const showEmptyState = Boolean(emptyState) && !track;
  const reduceMotion = useReducedMotion();
  // 切歌时用 track.id 作为 key，让整块歌词区在新旧曲目间做淡入淡出
  const lyricKey = track?.id ?? 'empty';

  return (
    <section
      className={`panel flex min-h-0 flex-col overflow-hidden rounded-[26px] ${className ?? ''}`}
      style={{ ['--lyric-pad' as string]: '50vh' } as CSSProperties}
    >
      {showEmptyState ? null : (
        <header className="flex shrink-0 items-center justify-between px-5 pt-4">
        <div className="flex items-baseline gap-2">
          <p className="text-[13px] font-medium text-ink">歌词</p>
          <p className="truncate text-[10.5px] text-ink-faint">
            {track?.lrcName || (hasLyrics ? 'LRC' : '还没有歌词')}
          </p>
        </div>
        {track ? (
          <span className="rounded-full bg-black/[0.045] px-2 py-0.5 text-[9.5px] text-ink-faint">
            {preset === 'lizi' ? '粒子舞台 · 全屏生效' : '经典歌词'}
          </span>
        ) : null}
        </header>
      )}

      <AnimatePresence mode="wait" initial={false}>
        {showEmptyState ? (
          <motion.div
            key="empty-state"
            className="flex min-h-0 flex-1 flex-col"
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24 }}
          >
            {emptyState}
          </motion.div>
        ) : hasLyrics ? (
          <motion.div
            key={lyricKey}
            className="flex min-h-0 flex-1 flex-col"
            initial={reduceMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0, transition: { duration: 0.16 } } : { opacity: 0, y: -10, transition: { duration: 0.2 } }}
            transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          >
            <LyricsStage
              lines={lines as LyricLine[]}
              activeIndex={activeIndex}
              timeOffset={timeOffset}
              preset="focus"
              wordByWord={wordByWord}
              onSeek={onSeek}
            />
          </motion.div>
        ) : (
          <motion.div
            key={`no-lyrics-${lyricKey}`}
            className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 text-center"
            initial={reduceMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
          >
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-black/[0.04] text-ink-faint">
              {track ? <MusicIcon width={20} height={20} /> : <SearchIcon width={19} height={19} />}
            </span>
            <p className="mt-3 text-[13.5px] font-medium text-ink-soft">
              {fetching ? '正在获取歌词…' : track ? '这首歌还没有歌词' : '还没有在播放的歌曲'}
            </p>
            <p className="mt-1.5 max-w-[320px] text-[11px] leading-relaxed text-ink-faint">
              {fetching
                ? '播放时自动从网易云取歌词，稍等一下。'
                : track
                  ? '换一首歌，或者在左边重新选一个歌单。'
                  : '在左边打开歌单或搜索歌曲，封面、音源和歌词会自动带出来。'}
            </p>
            {!track ? (
              <button
                type="button"
                onClick={onBrowse}
                className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[11.5px] font-medium text-white transition hover:opacity-90"
              >
                <SearchIcon width={13} height={13} />
                去找歌
              </button>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}