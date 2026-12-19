import type { Track } from '../types';
import { isOnlineSource, platformById } from '../services/platforms';
import { HeartIcon, PauseIcon, PlayIcon } from './Icons';

interface HeroStageProps {
  track: Track | null;
  isPlaying: boolean;
  busy?: boolean;
  error?: string | null;
  onRetry?: () => void;
  favorite: boolean;
  onToggle: () => void;
  onToggleFavorite: () => void;
  className?: string;
  /** 是否显示左上角封面小卡 */
  showThumb?: boolean;
}

export function HeroStage({
  track,
  isPlaying,
  busy = false,
  error,
  onRetry,
  favorite,
  onToggle,
  onToggleFavorite,
  className,
  showThumb = true,
}: HeroStageProps) {
  return (
    <section
      className={`hero relative shrink-0 overflow-hidden rounded-[28px] border border-white/45 ${className ?? ''}`}
    >
      {track?.cover ? (
        <div
          key={`art-${track.id}`}
          className="hero__art hero__art--in"
          style={{ backgroundImage: `url(${track.cover})` }}
          aria-hidden="true"
        />
      ) : (
        <div className="hero__fallback" aria-hidden="true" />
      )}
      <div className="hero__glow" aria-hidden="true" />
      <div className="hero__shine" aria-hidden="true" />
      <div className="hero__wash" aria-hidden="true" />
      <div className="hero__fade" aria-hidden="true" />

      <p className="hero__watermark" aria-hidden="true">
        {track?.artist?.split('/')[0]?.slice(0, 12) || 'ANNAI'}
      </p>

      {showThumb && track?.cover ? (
        <img
          key={`thumb-${track.id}`}
          src={track.cover}
          alt=""
          aria-hidden="true"
          className="hero__thumb absolute left-[clamp(14px,2vh,32px)] top-[clamp(10px,2vh,30px)] z-10 h-[clamp(34px,7vh,74px)] w-[clamp(34px,7vh,74px)] rounded-2xl object-cover"
        />
      ) : null}

      <div
        key={`meta-${track?.id ?? 'empty'}`}
        className={`hero__meta relative z-10 flex h-full flex-col justify-end p-5 sm:p-8 sm:pr-8 ${
          track ? 'pr-[116px]' : 'pr-16'
        }`}
      >
        <p className="text-[10px] font-medium tracking-[0.3em] text-ink-faint">
          {track?.album || (track && isOnlineSource(track.source) ? `${platformById(track.source).name} · 在线音源` : 'NOW PLAYING')}
        </p>
        <h2 className="hero__title mt-2 line-clamp-2 text-ink">
          {track?.title || '挑一首歌，开始播放'}
        </h2>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className="text-[13px] text-ink-soft">
            {track?.artist || '登录在线平台，自动同步歌单与歌词'}
          </p>
          {track && isOnlineSource(track.source) ? (
            <span className="rounded-full border border-black/10 bg-white/60 px-2 py-[2px] text-[9.5px] tracking-wide text-ink-soft">
              {platformById(track.source).name}音源
            </span>
          ) : null}
          {error ? (
            <button
              type="button"
              onClick={onRetry}
              title={error}
              className="rounded-full bg-rose-500/10 px-2 py-[3px] text-[9.5px] font-medium text-rose-600 transition hover:bg-rose-500/16"
            >
              音源加载失败 · 重试
            </button>
          ) : null}
        </div>
      </div>

      <div className="absolute bottom-4 right-4 z-10 flex items-center gap-2 sm:bottom-8 sm:right-8">
        {track ? (
          <button
            type="button"
            onClick={onToggleFavorite}
            aria-label={favorite ? '取消收藏' : '收藏'}
            className={`grid h-10 w-10 place-items-center rounded-full border transition ${
              favorite
                ? 'border-rose-200 bg-rose-50 text-rose-500'
                : 'border-black/10 bg-white/70 text-ink-soft hover:text-ink'
            }`}
          >
            <HeartIcon width={16} height={16} filled={favorite} />
          </button>
        ) : null}
        <button
          type="button"
          onClick={onToggle}
          disabled={!track}
          aria-label={busy ? '正在加载音频' : isPlaying ? '暂停' : '播放'}
          aria-busy={busy}
          className="grid h-12 w-12 place-items-center rounded-full bg-ink text-white shadow-[0_16px_34px_-18px_rgba(0,0,0,0.75)] transition hover:scale-[1.04] active:scale-95 disabled:opacity-35"
        >
          {busy ? <span className="player-spinner" aria-hidden="true" /> : isPlaying ? <PauseIcon width={19} height={19} /> : <PlayIcon width={19} height={19} />}
        </button>
      </div>
    </section>
  );
}