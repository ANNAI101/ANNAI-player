import { useMemo, useState } from 'react';
import type { Track } from '../types';
import type { Account } from '../store/useAccountStore';
import { useNeteaseStore } from '../store/useNeteaseStore';
import { platformById } from '../services/platforms';
import { activePlatform } from '../services/activePlatform';
import { useSettingsStore } from '../store/useSettingsStore';
import { formatTime } from '../utils/format';
import { hashHex } from '../utils/hash';
import { ChevronIcon, CloseIcon, HeartIcon, MusicIcon, PlugIcon, SearchIcon } from './Icons';

interface HomeFeedProps {
  tracks: Track[];
  favorites: string[];
  collection: string;
  onCollection: (id: string) => void;
  currentId?: string;
  isPlaying: boolean;
  onPlay: (trackId: string, queueIds: string[]) => void;
  onClose?: () => void;
  inputId?: string;
  account?: Account | null;
  onConnect?: () => void;
  onRelogin?: () => void;
  className?: string;
}

export function HomeFeed({
  tracks,
  favorites,
  collection,
  onCollection,
  currentId,
  isPlaying,
  onPlay,
  onClose,
  inputId = 'search-input',
  account,
  onConnect,
  onRelogin,
  className,
}: HomeFeedProps) {
  const [query, setQuery] = useState('');

  const playlists = useNeteaseStore((s) => s.playlists);
  const playlistStatus = useNeteaseStore((s) => s.playlistStatus);
  const playlistError = useNeteaseStore((s) => s.playlistError);
  const openId = useNeteaseStore((s) => s.openId);
  const openPlaylist = useNeteaseStore((s) => s.openPlaylist);
  const songs = useNeteaseStore((s) => s.songs);
  const songStatus = useNeteaseStore((s) => s.songStatus);
  const songError = useNeteaseStore((s) => s.songError);
  const keyword = useNeteaseStore((s) => s.keyword);
  const results = useNeteaseStore((s) => s.results);
  const searchStatus = useNeteaseStore((s) => s.searchStatus);
  const searchError = useNeteaseStore((s) => s.searchError);
  const sessionValid = useNeteaseStore((s) => s.sessionValid);
  const showCount = useSettingsStore((s) => s.showPlaylistCount);
  const showCreator = useSettingsStore((s) => s.showPlaylistCreator);
  const playlistSort = useSettingsStore((s) => s.playlistSort);

  const sortedPlaylists = useMemo(() => {
    if (playlistSort === 'default') return playlists;
    const list = playlists.slice();
    if (playlistSort === 'count') list.sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
    else list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
    return list;
  }, [playlists, playlistSort]);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const favTracks = useMemo(
    () => favorites.map((id) => trackById.get(id)).filter((t): t is Track => Boolean(t)),
    [favorites, trackById],
  );

  const searchMode = Boolean(keyword);
  const favoriteMode = !searchMode && !openId && collection === 'favorites';

  const rows: Track[] = useMemo(() => {
    if (searchMode) {
      return (results ?? [])
        .map((song) => trackById.get(trackIdOf(song.id)))
        .filter((t): t is Track => Boolean(t));
    }
    if (openId) {
      return songs
        .map((song) => trackById.get(trackIdOf(song.id)))
        .filter((t): t is Track => Boolean(t));
    }
    if (favoriteMode) return favTracks;
    return [];
  }, [searchMode, results, openId, songs, trackById, favoriteMode, favTracks]);

  const queueIds = useMemo(() => rows.map((t) => t.id), [rows]);

  const submitSearch = () => {
    if (!account) {
      onConnect?.();
      return;
    }
    const value = query.trim();
    if (!value) return;
    void useNeteaseStore.getState().search(value);
  };

  const subtitle = !account
    ? '连接在线平台后自动同步歌单'
    : playlistStatus === 'loading'
      ? '正在同步歌单…'
      : `${playlists.length} 个歌单 · 高清封面`;

  return (
    <aside className={`flex h-full min-h-0 flex-col ${className ?? ''}`}>
      <div className="flex items-start justify-between px-6 pb-4 pt-[38px]">
        <div>
          <p className="text-[10.5px] font-medium tracking-[0.36em] text-ink-faint">ANNAI</p>
          <h1 className="mt-1.5 text-[27px] font-semibold leading-none tracking-tight text-ink">
            我的音乐
          </h1>
          <p className="mt-2 text-[11.5px] text-ink-faint">{subtitle}</p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-ink-faint transition hover:bg-black/5 hover:text-ink lg:hidden"
            aria-label="关闭"
          >
            <CloseIcon width={16} height={16} />
          </button>
        ) : null}
      </div>

      {account ? (
        <button
          type="button"
          onClick={onConnect}
          className="mx-6 flex items-center gap-2.5 rounded-2xl border border-black/[0.055] bg-white/80 px-3 py-2 text-left transition hover:bg-white"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-[#ece7df] text-[12px] font-semibold text-ink-soft">
            {account.avatar ? (
              <img src={account.avatar} alt="" className="h-full w-full object-cover" />
            ) : (
              account.nickname.slice(0, 1)
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[11.5px] font-medium text-ink">
              {greetingText()}，{account.nickname}
            </span>
            <span className="block truncate text-[10px] text-ink-faint">
              {platformById(account.platform).name} · {account.uid ? `ID ${account.uid}` : '已连接'}
            </span>
          </span>
          <ChevronIcon width={12} height={12} className="shrink-0 text-ink-faint" />
        </button>
      ) : (
        <button
          type="button"
          onClick={onConnect}
          className="lg-tile mx-6 flex flex-col items-center gap-2 rounded-2xl py-3.5 transition"
        >
          <span className="lg-tile__mark grid h-8 w-8 place-items-center rounded-full text-ink-soft">
            <PlugIcon width={16} height={16} />
          </span>
          <span className="text-[12px] font-semibold text-ink">连接在线平台</span>
          <span className="text-[10px] text-ink-faint">网易云扫码、QQ/酷狗粘 Cookie、Spotify 授权</span>
        </button>
      )}

      {account && account.platform === 'netease' && sessionValid === false ? (
        <button
          type="button"
          onClick={onRelogin ?? onConnect}
          className="mx-6 mt-2 flex items-center gap-2 rounded-xl bg-[#fff3e8] px-3 py-2 text-left text-[10.5px] leading-snug text-[#9a5b1f] transition hover:bg-[#ffe9d7]"
        >
          <span className="min-w-0 flex-1">
            登录状态已失效，部分歌曲会变成 30 秒试听 —— 点这里重新扫码
          </span>
          <ChevronIcon width={12} height={12} className="shrink-0" />
        </button>
      ) : null}

      <form
        className="px-6 pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          submitSearch();
        }}
      >
        <div className="lg-input flex items-center gap-2 rounded-2xl px-3 py-1.5 transition">
          <SearchIcon width={15} height={15} className="shrink-0 text-ink-faint" />
          <input
            id={inputId}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              if (!event.target.value) useNeteaseStore.getState().clearSearch();
            }}
            placeholder={account ? '搜索歌曲、歌手' : '登录后可搜索歌曲'}
            readOnly={!account}
            spellCheck={false}
            className={`min-w-0 flex-1 bg-transparent py-1.5 text-[12.5px] outline-none placeholder:text-ink-faint ${
              account ? 'text-ink' : 'cursor-pointer text-ink-faint'
            }`}
            aria-label={account ? '搜索歌曲、歌手' : '登录后可搜索歌曲'}
            onClick={() => {
              if (!account) onConnect?.();
            }}
          />
          {searchMode ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                useNeteaseStore.getState().clearSearch();
              }}
              aria-label="清空搜索"
              className="shrink-0 rounded-full p-1 text-ink-faint transition hover:text-ink"
            >
              <CloseIcon width={11} height={11} />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!account || searchStatus === 'loading'}
              className="shrink-0 rounded-xl bg-ink px-3 py-1.5 text-[11.5px] font-medium text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {searchStatus === 'loading' ? '搜索中' : '搜索'}
            </button>
          )}
        </div>
        {searchError ? (
          <p className="mt-1.5 px-1 text-[10.5px] leading-relaxed text-rose-500">{searchError}</p>
        ) : null}
        {!account ? (
          <p className="mt-1.5 px-1 text-[10px] leading-relaxed text-ink-faint">
            未连接在线平台：搜索与播放已锁定，登录后自动解锁并同步歌单
          </p>
        ) : null}
      </form>

      {!searchMode && !openId ? (
        <div className="flex items-center gap-1 px-6 pb-2 pt-4">
          <button
            type="button"
            onClick={() => onCollection('all')}
            className={`rounded-full px-2.5 py-1 text-[11px] transition ${
              collection !== 'favorites' ? 'bg-ink text-white' : 'bg-white text-ink-soft hover:text-ink'
            }`}
          >
            歌单 <span className="numeric opacity-55">{playlists.length}</span>
          </button>
          <button
            type="button"
            onClick={() => onCollection('favorites')}
            className={`rounded-full px-2.5 py-1 text-[11px] transition ${
              collection === 'favorites' ? 'bg-ink text-white' : 'bg-white text-ink-soft hover:text-ink'
            }`}
          >
            收藏 <span className="numeric opacity-55">{favorites.length}</span>
          </button>
        </div>
      ) : null}

      <div className="sheet-scroll thin-scroll min-h-0 flex-1 overflow-y-auto px-6 pb-12 pt-1">
        {searchMode ? (
          <Section
            title={`「${keyword}」的搜索结果`}
            hint={searchStatus === 'loading' ? '搜索中…' : `${rows.length} 首`}
            onBack={() => {
              setQuery('');
              useNeteaseStore.getState().clearSearch();
            }}
          >
            {searchStatus === 'loading' ? (
              <SkeletonRows />
            ) : rows.length ? (
              rows.map((track, i) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={i}
                  active={track.id === currentId}
                  playing={track.id === currentId && isPlaying}
                  onClick={() => onPlay(track.id, queueIds)}
                />
              ))
            ) : (
              <p className="px-1 py-8 text-center text-[11.5px] text-ink-faint">没搜到，换个关键词试试</p>
            )}
          </Section>
        ) : openId ? (
          <Section
            title={openPlaylist?.name ?? '歌单'}
            hint={songStatus === 'loading' ? '加载中…' : `${rows.length} 首`}
            onBack={() => useNeteaseStore.getState().closePlaylist()}
            cover={openPlaylist?.cover}
          >
            {songStatus === 'loading' ? (
              <SkeletonRows />
            ) : songStatus === 'error' ? (
              <p className="px-1 py-8 text-center text-[11.5px] text-rose-500">{songError}</p>
            ) : rows.length ? (
              rows.map((track, i) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={i}
                  active={track.id === currentId}
                  playing={track.id === currentId && isPlaying}
                  onClick={() => onPlay(track.id, queueIds)}
                />
              ))
            ) : (
              <p className="px-1 py-8 text-center text-[11.5px] text-ink-faint">这个歌单还是空的</p>
            )}
          </Section>
        ) : favoriteMode ? (
          <Section title="本机收藏" hint={`${favTracks.length} 首`}>
            {favTracks.length ? (
              favTracks.map((track, i) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={i}
                  active={track.id === currentId}
                  playing={track.id === currentId && isPlaying}
                  onClick={() => onPlay(track.id, favTracks.map((t) => t.id))}
                />
              ))
            ) : (
              <p className="px-1 py-8 text-center text-[11.5px] text-ink-faint">
                还没有收藏，播放时点右下角的心
              </p>
            )}
          </Section>
        ) : (
          <>
            <div className="mb-2.5 flex items-center justify-between px-1">
              <p className="text-[10px] font-medium tracking-[0.2em] text-ink-faint">PLAYLISTS</p>
              {account ? (
                <button
                  type="button"
                  onClick={() => void useNeteaseStore.getState().reload()}
                  className="text-[10.5px] text-ink-faint transition hover:text-ink"
                >
                  {playlistStatus === 'loading' ? '同步中…' : '刷新'}
                </button>
              ) : null}
            </div>

            {!account ? (
              <EmptyState
                title="还没有登录"
                lines={['扫码、粘 Cookie 或授权登录，', '登录后自动同步全部歌单、高清封面与歌词。']}
                onConnect={onConnect}
              />
            ) : playlistStatus === 'loading' ? (
              <div className="grid grid-cols-2 gap-3.5">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="rounded-[22px] bg-white p-2.5">
                    <div className="aspect-square animate-pulse rounded-[16px] bg-black/[0.06]" />
                    <div className="mt-2 h-3 w-3/4 animate-pulse rounded bg-black/[0.06]" />
                    <div className="mt-1.5 h-2.5 w-1/2 animate-pulse rounded bg-black/[0.05]" />
                  </div>
                ))}
              </div>
            ) : playlistStatus === 'error' ? (
              <EmptyState
                title="歌单没同步下来"
                lines={[playlistError || '网易云接口暂时不可用', '点右上角刷新，或重新登录一次。']}
                onConnect={onConnect}
              />
            ) : playlists.length ? (
              <div className="grid grid-cols-2 gap-3.5">
                {sortedPlaylists.map((playlist) => (
                  <button
                    key={playlist.id}
                    type="button"
                    onClick={() => void useNeteaseStore.getState().open(playlist.id)}
                    className="group relative rounded-[22px] border border-black/[0.035] bg-white p-2.5 text-left transition duration-300 hover:-translate-y-0.5 hover:border-black/10 hover:shadow-[0_20px_40px_-32px_rgba(0,0,0,0.6)]"
                  >
                    <div className="relative aspect-square overflow-hidden rounded-[16px] bg-black/[0.045]">
                      {playlist.cover ? (
                        <img
                          src={playlist.cover}
                          alt=""
                          loading="lazy"
                          draggable={false}
                          className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]"
                        />
                      ) : (
                        <div className="grid h-full w-full place-items-center text-ink-faint">
                          <MusicIcon width={22} height={22} />
                        </div>
                      )}
                      {playlist.special === 5 ? (
                        <span className="absolute left-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-white/90 text-rose-500 shadow-sm">
                          <HeartIcon filled width={12} height={12} />
                        </span>
                      ) : null}
                      {showCount ? (
                        <span className="numeric absolute bottom-2 right-2 rounded-full bg-black/45 px-1.5 py-0.5 text-[9px] text-white/90">
                          {playlist.count} 首
                        </span>
                      ) : null}
                    </div>
                    <div className="px-1 pb-0.5 pt-2">
                      <p className="truncate text-[12.5px] font-medium text-ink">{playlist.name}</p>
                      {showCreator ? (
                        <p className="mt-0.5 truncate text-[10.5px] text-ink-faint">
                          {playlist.creator || '网易云音乐'}
                        </p>
                      ) : null}
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <EmptyState
                title="账号里还没有歌单"
                lines={['在网易云里创建或收藏歌单，', '回到这里点刷新就会出现。']}
              />
            )}
          </>
        )}
      </div>
    </aside>
  );
}

/* ---------------- 小组件 ---------------- */

function Section({
  title,
  hint,
  onBack,
  cover,
  children,
}: {
  title: string;
  hint?: string;
  onBack?: () => void;
  cover?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="-mx-1 mb-2 flex items-center gap-2 px-1 py-2">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="返回"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white text-ink-soft shadow-sm transition hover:text-ink"
          >
            <ChevronIcon width={12} height={12} className="rotate-180" />
          </button>
        ) : null}
        {cover ? (
          <img src={cover} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" loading="lazy" />
        ) : null}
        <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-ink">{title}</p>
        {hint ? <span className="numeric shrink-0 text-[10px] text-ink-faint">{hint}</span> : null}
      </div>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

function TrackRow({
  track,
  index,
  active,
  playing,
  onClick,
}: {
  track: Track;
  index: number;
  active: boolean;
  playing: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition ${
        active ? 'bg-black/[0.055]' : 'hover:bg-black/[0.035]'
      }`}
    >
      <span className="numeric w-4 shrink-0 text-center text-[10px] text-ink-faint">
        {active && playing ? (
          <span className="mx-auto flex h-3 items-end justify-center gap-[2px]">
            <i className="w-[2px] rounded-sm bg-[var(--accent)]" style={{ height: '100%' }} />
            <i className="w-[2px] rounded-sm bg-[var(--accent)]" style={{ height: '55%' }} />
            <i className="w-[2px] rounded-sm bg-[var(--accent)]" style={{ height: '80%' }} />
          </span>
        ) : (
          index + 1
        )}
      </span>
      <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-black/[0.045]">
        {track.cover ? (
          <img src={track.cover} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover" />
        ) : (
          <span className="grid h-full w-full place-items-center text-ink-faint">
            <MusicIcon width={14} height={14} />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={`block truncate text-[12px] font-medium ${active ? 'text-[var(--accent-ink)]' : 'text-ink'}`}
        >
          {track.title}
        </span>
        <span className="mt-0.5 block truncate text-[10.5px] text-ink-faint">{track.artist}</span>
      </span>
      <span className="numeric shrink-0 text-[10px] text-ink-faint">
        {track.duration ? formatTime(track.duration) : ''}
      </span>
    </button>
  );
}

function SkeletonRows() {
  return (
    <div className="flex flex-col gap-1 pt-1">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex items-center gap-2.5 px-2 py-1.5">
          <span className="h-9 w-9 animate-pulse rounded-lg bg-black/[0.06]" />
          <span className="flex-1">
            <span className="block h-3 w-2/3 animate-pulse rounded bg-black/[0.06]" />
            <span className="mt-1.5 block h-2.5 w-1/3 animate-pulse rounded bg-black/[0.05]" />
          </span>
        </div>
      ))}
    </div>
  );
}

function EmptyState({
  title,
  lines,
  onConnect,
}: {
  title: string;
  lines: string[];
  onConnect?: () => void;
}) {
  return (
    <div className="rounded-3xl border border-dashed border-black/10 bg-white/50 px-5 py-9 text-center">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-white text-ink-faint shadow-sm">
        <MusicIcon width={20} height={20} />
      </span>
      <p className="mt-3 text-[13px] font-medium text-ink-soft">{title}</p>
      <p className="mt-1.5 text-[11px] leading-relaxed text-ink-faint">
        {lines.map((line, i) => (
          <span key={i}>
            {line}
            {i < lines.length - 1 ? <br /> : null}
          </span>
        ))}
      </p>
      {onConnect ? (
        <button
          type="button"
          onClick={onConnect}
          className="mt-3 rounded-xl bg-ink px-3.5 py-1.5 text-[11px] font-medium text-white transition hover:opacity-90"
        >
          去登录
        </button>
      ) : null}
    </div>
  );
}

function greetingText(date = new Date()) {
  const hour = date.getHours();
  if (hour < 5) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 13) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

/** 与 useNeteaseStore.songToTrack 保持一致（前缀必须是当前平台 id，不是硬编码） */
function trackIdOf(remoteId: string) {
  return `t-${hashHex(`${activePlatform()}:${remoteId}`)}`;
}