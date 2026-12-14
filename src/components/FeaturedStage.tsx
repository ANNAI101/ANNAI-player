import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { fetchFeatured } from '../services/neteaseApi';
import type { RemotePlaylist, RemoteSong } from '../services/neteaseApi';
import { activePlatform } from '../services/activePlatform';
import { platformById } from '../services/platforms';
import { DiscIcon, PlayIcon, SparkIcon } from './Icons';
import { CardRail } from './CardRail';
import ShinyText from './ShinyText';
import SpotlightCard from './SpotlightCard';
import { useSettingsStore } from '../store/useSettingsStore';

/** 播放量：过万折算成「x 万」 */
function formatCount(n: number) {
  if (!Number.isFinite(n) || n <= 0) return '0';
  return n >= 10000 ? `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万` : String(n);
}

interface FeaturedStageProps {
  /** 已登录网易云才给拉精选；没登录这里只显示登录引导 */
  signedIn: boolean;
  /** 当前账号 uid，换账号要重新拉一份（精选跟着账号变） */
  uid: string;
  /** 紧凑模式：塞在歌词面板的空状态里，只留一条歌单轨道 */
  compact?: boolean;
  onRequireLogin: () => void;
  onPlaySong: (song: RemoteSong, queue: RemoteSong[]) => void;
  onPlayPlaylist: (id: string) => Promise<void> | void;
}

type Status = 'idle' | 'loading' | 'ready' | 'error';

export function FeaturedStage({
  signedIn,
  uid,
  compact = false,
  onRequireLogin,
  onPlaySong,
  onPlayPlaylist,
}: FeaturedStageProps) {
  /** 省电动效时关掉标题流光，其余静效仍可保留 */
  const lite = useSettingsStore((s) => s.motion) === 'lite';
  const [daily, setDaily] = useState<RemoteSong[]>([]);
  const [playlists, setPlaylists] = useState<RemotePlaylist[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');
  const [openingId, setOpeningId] = useState('');
  /** 每次换一批自增，用作轨道 key，让新内容从头开始显示 */
  const [batch, setBatch] = useState(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!signedIn) {
      setStatus('idle');
      setDaily([]);
      setPlaylists([]);
      return;
    }
    setStatus('loading');
    setError('');
    try {
      const data = await fetchFeatured();
      if (!alive.current) return;
      setDaily(data.daily);
      setPlaylists(data.playlists);
      setStatus('ready');
      setBatch((n) => n + 1);
    } catch (err) {
      if (!alive.current) return;
      setError(err instanceof Error ? err.message : '精选加载失败');
      setStatus('error');
    }
  }, [signedIn]);

  useEffect(() => {
    void load();
  }, [load, uid]);

  /** 卡片宽度：紧凑模式小一号，塞进歌词面板的空状态 */
  const cardW = compact ? 'w-[132px]' : 'w-[158px] sm:w-[176px] lg:w-[196px]';

  const openPlaylist = async (id: string) => {
    if (openingId) return;
    setOpeningId(id);
    try {
      await onPlayPlaylist(id);
    } finally {
      setTimeout(() => setOpeningId((cur) => (cur === id ? '' : cur)), 600);
    }
  };

  return (
    <SpotlightCard
      theme="light"
      spotlightColor="rgba(202, 162, 96, 0.62)"
      intensity={compact ? 0 : 0.8}
      spotlightSize={compact ? 200 : 340}
      softness={0.86}
      borderGlow={0}
      proximity={120}
      smoothing={0.42}
      grain={0}
      className="flex min-h-0 flex-1 flex-col"
      style={
        {
          padding: 0,
          borderRadius: 0,
          '--spotlight-card-surface': 'transparent',
          '--spotlight-card-shadow': 'none',
          '--spotlight-card-border': 'transparent',
        } as CSSProperties
      }
    >
      <header className="flex shrink-0 items-center justify-between gap-3 px-5 pt-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-black/[0.05] text-ink-soft">
            <SparkIcon width={15} height={15} />
          </span>
          <div className="min-w-0">
            <ShinyText
              text={`${platformById(activePlatform()).name}精选`}
              color="#1d1a16"
              shineColor="#c9a45f"
              speed={2.2}
              delay={2.4}
              shineWidth={34}
              softness={0.86}
              direction="left"
              easing="smooth"
              className="max-w-full truncate text-[13px] font-medium"
              disabled={lite}
            />
            <p className="truncate text-[10.5px] text-ink-faint">
              {signedIn ? '按你的账号口味生成，换账号内容就不同' : '登录后才能查看为你生成的精选'}
            </p>
          </div>
        </div>
        {signedIn ? (
          <button
            type="button"
            onClick={() => void load()}
            className="shrink-0 rounded-full border border-black/[0.08] bg-white/70 px-2.5 py-1 text-[10.5px] text-ink-soft transition hover:text-ink"
          >
            换一批
          </button>
        ) : null}
      </header>

      {!signedIn ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-black/[0.04] text-ink-faint">
            <SparkIcon width={20} height={20} />
          </span>
          <p className="mt-3 text-[13.5px] font-medium text-ink-soft">精选要登录网易云才解锁</p>
          <p className="mt-1.5 max-w-[320px] text-[11px] leading-relaxed text-ink-faint">
            每日推荐和私人歌单都是按账号算的，登进来才会看到属于你的那一份。
          </p>
          <button
            type="button"
            onClick={onRequireLogin}
            className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[11.5px] font-medium text-white transition hover:opacity-90"
          >
            扫码登录网易云
          </button>
        </div>
      ) : (
        <div className="thin-scroll mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">
          {status === 'loading' && !daily.length && !playlists.length ? (
            <div className="flex gap-2.5 overflow-hidden">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className={`shrink-0 ${cardW}`}>
                  <div className="aspect-square w-full animate-pulse rounded-[18px] bg-black/[0.05]" />
                  <div className="mt-2 h-2.5 w-3/4 animate-pulse rounded-full bg-black/[0.05]" />
                </div>
              ))}
            </div>
          ) : null}

          {status === 'error' ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <p className="text-[12px] text-ink-soft">{error || '精选加载失败'}</p>
              <button
                type="button"
                onClick={() => void load()}
                className="mt-3 rounded-full border border-black/[0.1] bg-white/70 px-3 py-1.5 text-[11px] text-ink transition hover:text-ink-soft"
              >
                重新加载
              </button>
            </div>
          ) : null}

          {playlists.length ? (
            <CardRail key={`pl-${batch}`} title="为你推荐的歌单" soundSide="left">
              {playlists.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void openPlaylist(item.id)}
                  title={item.description || item.name}
                  className={`group block text-left ${cardW}`}
                >
                  <span className="lg-card block p-2">
                    <span className="relative block overflow-hidden rounded-[15px] bg-black/[0.05]">
                      {item.cover ? (
                        <img
                          src={item.cover}
                          alt={item.name}
                          loading="lazy"
                          className="aspect-square w-full object-cover transition duration-500 group-hover:scale-[1.05]"
                        />
                      ) : (
                        <span className="grid aspect-square w-full place-items-center text-ink-faint">
                          <DiscIcon width={22} height={22} />
                        </span>
                      )}
                      <span className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/45 via-black/10 to-transparent opacity-0 transition duration-300 group-hover:opacity-100" />
                      <span className="absolute right-2 top-2 rounded-full bg-black/45 px-1.5 py-[3px] text-[9.5px] leading-none text-white/90">
                        {formatCount(item.count)} 首
                      </span>
                      <span className="pointer-events-none absolute inset-0 grid place-items-center opacity-0 transition duration-300 group-hover:opacity-100">
                        <span className="grid h-9 w-9 place-items-center rounded-full bg-white/95 text-ink shadow-[0_8px_18px_-8px_rgba(0,0,0,0.5)]">
                          <PlayIcon width={13} height={13} />
                        </span>
                      </span>
                      {openingId === item.id ? (
                        <span className="absolute inset-0 grid place-items-center bg-black/40 text-[10px] text-white">
                          正在取歌…
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-2 line-clamp-2 h-[30px] px-0.5 text-[11px] leading-snug text-ink-soft transition group-hover:text-ink">
                      {item.name}
                    </span>
                  </span>
                </button>
              ))}
            </CardRail>
          ) : null}

          {daily.length && !compact ? (
            <section key={`daily-${batch}`} className="mt-8">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-[11px] font-medium text-ink-soft">
                  每日推荐 <span className="numeric ml-1 text-ink-faint">{daily.length} 首</span>
                </p>
                <button
                  type="button"
                  onClick={() => daily[0] && onPlaySong(daily[0], daily)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-black/[0.08] bg-white/70 px-2 py-[3px] text-[10px] text-ink-soft transition hover:text-ink"
                >
                  <PlayIcon width={9} height={9} />
                  播放全部
                </button>
              </div>
              <div className="grid grid-cols-3 gap-x-2.5 gap-y-4 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {daily.map((song, i) => (
                <button
                  key={song.id}
                  type="button"
                  onClick={() => onPlaySong(song, daily)}
                  title={`${song.title} · ${song.artist}`}
                  className="group block w-full text-left"
                >
                  <span className="lg-card block p-2">
                  <span className="relative block overflow-hidden rounded-[14px] bg-black/[0.05]">
                    {song.coverThumb || song.cover ? (
                      <img
                        src={song.coverThumb || song.cover}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        className="aspect-square w-full object-cover transition duration-500 group-hover:scale-[1.06]"
                      />
                    ) : (
                      <span className="grid aspect-square w-full place-items-center text-ink-faint">
                        <DiscIcon width={16} height={16} />
                      </span>
                    )}
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-black/45 px-1.5 py-[3px] text-[9px] leading-none text-white/85">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="pointer-events-none absolute inset-0 grid place-items-center opacity-0 transition duration-300 group-hover:opacity-100">
                      <span className="grid h-8 w-8 place-items-center rounded-full bg-white/95 text-ink shadow-[0_8px_18px_-8px_rgba(0,0,0,0.5)]">
                        <PlayIcon width={12} height={12} />
                      </span>
                    </span>
                  </span>
                  <span className="mt-1.5 line-clamp-1 px-0.5 text-[11px] leading-snug text-ink-soft transition group-hover:text-ink">
                    {song.title}
                  </span>
                  <span className="line-clamp-1 px-0.5 text-[10px] text-ink-faint">{song.artist}</span>
                  </span>
                </button>
              ))}
              </div>
            </section>
          ) : null}

          {status === 'ready' && !daily.length && !playlists.length ? (
            <p className="py-10 text-center text-[11.5px] text-ink-faint">
              这个账号暂时没有拿到精选，过一会儿再试。
            </p>
          ) : null}
        </div>
      )}
    </SpotlightCard>
  );
}
