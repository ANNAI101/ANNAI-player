import { create } from 'zustand';
import { fetchPlaylist, fetchPlaylists, searchSongs } from '../services/neteaseApi';
import { checkSession } from '../services/platformAuth';
import { activePlatform } from '../services/activePlatform';
import type { RemotePlaylist, RemoteSong } from '../services/neteaseApi';
import type { OnlinePlatformId } from '../services/platforms';
import type { Track } from '../types';
import { paletteFromSeed } from '../utils/color';
import { hashHex } from '../utils/hash';
import { useLibraryStore } from './useLibraryStore';

/** 搜索/歌单接口的歌曲 → 资料库曲目（地址与歌词等到播放时再取） */
export function songToTrack(song: RemoteSong, platform: OnlinePlatformId = activePlatform()): Track {
  const id = `t-${hashHex(`${platform}:${song.id}`)}`;
  return {
    id,
    title: song.title,
    artist: song.artist,
    album: song.album,
    duration: song.duration,
    fileName: song.title,
    fileSize: 0,
    mime: 'audio/mpeg',
    cover: song.cover || '',
    palette: paletteFromSeed(id),
    url: '',
    source: platform,
    remoteId: song.id,
    addedAt: Date.now(),
  };
}

type Status = 'idle' | 'loading' | 'ready' | 'error';

interface NeteaseStore {
  /** 当前在线平台：切换平台时整块状态要作废 */
  platform: OnlinePlatformId;
  uid: string | null;
  playlists: RemotePlaylist[];
  playlistStatus: Status;
  playlistError: string;
  /** null = 还没检查；false = 会话过期，需要重新登录 */
  sessionValid: boolean | null;

  openId: string | null;
  openPlaylist: RemotePlaylist | null;
  songs: RemoteSong[];
  songStatus: Status;
  songError: string;

  keyword: string;
  results: RemoteSong[] | null;
  searchStatus: Status;
  searchError: string;

  load: (uid?: string) => Promise<void>;
  reload: () => Promise<void>;
  open: (id: string) => Promise<void>;
  closePlaylist: () => void;
  search: (keyword: string) => Promise<void>;
  clearSearch: () => void;
  reset: (platform?: OnlinePlatformId) => void;
}

export const useNeteaseStore = create<NeteaseStore>()((set, get) => ({
  platform: activePlatform(),
  uid: null,
  playlists: [],
  playlistStatus: 'idle',
  playlistError: '',
  sessionValid: null,

  openId: null,
  openPlaylist: null,
  songs: [],
  songStatus: 'idle',
  songError: '',

  keyword: '',
  results: null,
  searchStatus: 'idle',
  searchError: '',

  async load(uid) {
    const platform = activePlatform();
    if (get().platform !== platform) set({ platform });
    set({ uid: uid ?? null, playlistStatus: 'loading', playlistError: '' });
    void checkSession(platform).then((ok) => {
      if (activePlatform() !== platform) return;
      const was = get().sessionValid;
      set({ sessionValid: ok });
      // 从「未登录」变成「已登录」时，之前拿到的匿名试听地址要作废
      if (ok && was === false) useLibraryStore.getState().invalidateOnlineMedia();
    });
    try {
      const playlists = await fetchPlaylists(uid, platform);
      if (activePlatform() !== platform) return;
      set({ playlists, playlistStatus: 'ready' });
    } catch (error) {
      if (activePlatform() !== platform) return;
      set({
        playlistStatus: 'error',
        playlistError: error instanceof Error ? error.message : '歌单同步失败',
      });
    }
  },

  async reload() {
    set({ playlistStatus: 'idle' });
    await get().load(get().uid ?? undefined);
  },

  async open(id) {
    const platform = activePlatform();
    const known = get().playlists.find((p) => p.id === id) ?? null;
    set({
      openId: id,
      openPlaylist: known,
      songs: [],
      songStatus: 'loading',
      songError: '',
      results: null,
      keyword: '',
      searchStatus: 'idle',
      searchError: '',
    });
    try {
      const data = await fetchPlaylist(id, platform);
      if (get().openId !== id || activePlatform() !== platform) return;
      useLibraryStore.getState().upsertTracks(data.tracks.map((song) => songToTrack(song, platform)));
      set({ openPlaylist: data.playlist, songs: data.tracks, songStatus: 'ready' });
    } catch (error) {
      if (get().openId !== id) return;
      set({
        songStatus: 'error',
        songError: error instanceof Error ? error.message : '歌单加载失败',
      });
    }
  },

  closePlaylist() {
    set({ openId: null, openPlaylist: null, songs: [], songStatus: 'idle', songError: '' });
  },

  async search(keyword) {
    const platform = activePlatform();
    const q = keyword.trim();
    if (!q) {
      set({ results: null, keyword: '', searchStatus: 'idle', searchError: '' });
      return;
    }
    set({ keyword: q, searchStatus: 'loading', searchError: '', openId: null, openPlaylist: null });
    try {
      const songs = await searchSongs(q, 30, platform);
      if (get().keyword !== q || activePlatform() !== platform) return;
      useLibraryStore.getState().upsertTracks(songs.map((song) => songToTrack(song, platform)));
      set({ results: songs, searchStatus: 'ready' });
    } catch (error) {
      if (get().keyword !== q) return;
      set({
        searchStatus: 'error',
        searchError: error instanceof Error ? error.message : '搜索失败',
      });
    }
  },

  clearSearch() {
    set({ keyword: '', results: null, searchStatus: 'idle', searchError: '' });
  },

  reset(platform) {
    set({
      platform: platform ?? activePlatform(),
      uid: null,
      playlists: [],
      playlistStatus: 'idle',
      playlistError: '',
      sessionValid: null,
      openId: null,
      openPlaylist: null,
      songs: [],
      songStatus: 'idle',
      songError: '',
      keyword: '',
      results: null,
      searchStatus: 'idle',
      searchError: '',
    });
  },
}));
