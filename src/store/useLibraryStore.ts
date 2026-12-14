import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AudioMeta, ImportIssue, ImportReport, Playlist, RemoteTrackData, Track } from '../types';
import { readAudioMeta } from '../parser/id3';
import { parseLrc } from '../parser/lrc';
import { isOnlineSource } from '../services/platforms';
import { paletteFromBlob, paletteFromSeed } from '../utils/color';
import { extOf, stripExt } from '../utils/format';
import { hashHex } from '../utils/hash';
import { smallCoverDataUrl, surrogateCover } from '../utils/image';
import { readTextFile } from '../utils/text';

const AUDIO_EXT = ['mp3', 'mp2', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'weba', 'webm', 'wma'];

const AUDIO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  mp2: 'audio/mpeg',
  flac: 'audio/flac',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  weba: 'audio/webm',
  webm: 'audio/webm',
  wma: 'audio/x-ms-wma',
};

function isAudioFile(file: File): boolean {
  return file.type.startsWith('audio/') || AUDIO_EXT.includes(extOf(file.name));
}

function isLrcFile(file: File): boolean {
  return extOf(file.name) === 'lrc';
}

/** 曲目 id 只跟「文件名 + 大小」有关，重新导入同一文件能对上收藏与歌单 */
function makeTrackId(file: File): string {
  return `t-${hashHex(`${file.name}:${file.size}`)}`;
}

let probeEl: HTMLAudioElement | null = null;
function canPlayMime(mime: string): boolean {
  if (!probeEl) probeEl = document.createElement('audio');
  const verdict = probeEl.canPlayType(mime);
  return verdict === 'probably' || verdict === 'maybe';
}

/** 用临时 audio 读时长；超时或失败返回 0，不阻塞导入 */
function probeDuration(url: string, timeoutMs = 12000): Promise<number> {
  return new Promise((resolve) => {
    const el = document.createElement('audio');
    let settled = false;
    const finish = (value: number) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      el.src = '';
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(0), timeoutMs);
    el.preload = 'metadata';
    el.onloadedmetadata = () => finish(Number.isFinite(el.duration) ? el.duration : 0);
    el.onerror = () => finish(0);
    el.src = url;
  });
}

async function readText(file: File): Promise<string> {
  return readTextFile(file);
}

export interface LibraryStore {
  tracks: Track[];
  playlists: Playlist[];
  favorites: string[];
  importing: { done: number; total: number } | null;

  addFiles: (files: File[], lyricFallbackId?: string) => Promise<ImportReport>;
  addRemote: (data: RemoteTrackData) => Promise<Track>;
  /** 批量写入在线曲目元数据：已有的只补空字段，不覆盖已解析的地址/歌词 */
  upsertTracks: (tracks: Track[]) => void;
  updateTrack: (id: string, patch: Partial<Track>) => void;
  /** 登录态变化后清掉在线曲目的地址新鲜度，让它们按新会话重新取地址（否则会一直用匿名 30 秒试听） */
  invalidateOnlineMedia: () => void;
  removeTrack: (id: string) => void;
  toggleFavorite: (id: string) => boolean;
  attachLyric: (trackId: string, text: string, name: string) => boolean;

  createPlaylist: (name: string) => Playlist;
  deletePlaylist: (id: string) => void;
  renamePlaylist: (id: string, name: string) => void;
  addToPlaylist: (playlistId: string, trackId: string) => 'added' | 'duplicate' | 'missing';
  removeFromPlaylist: (playlistId: string, trackId: string) => void;
}

export const useLibraryStore = create<LibraryStore>()(
  persist(
    (set, get) => ({
      tracks: [],
      playlists: [],
      favorites: [],
      importing: null,

      async addFiles(files, lyricFallbackId) {
        const issues: ImportIssue[] = [];
        const audioFiles = files.filter(isAudioFile);
        const lrcFiles = files.filter(isLrcFile);

        if (!audioFiles.length && !lrcFiles.length) {
          return {
            added: 0,
            matchedLyrics: 0,
            issues: [{ fileName: '—', reason: '没有识别到音频文件或 .lrc 歌词文件' }],
          };
        }

        // 歌词先建索引：去掉扩展名后小写比对
        const lrcMap = new Map<string, File>();
        for (const file of lrcFiles) {
          lrcMap.set(stripExt(file.name).toLowerCase(), file);
        }

        const consumedLrc = new Set<string>();
        const pending: Track[] = [];
        let matchedLyrics = 0;

        set({ importing: { done: 0, total: audioFiles.length } });

        for (const file of audioFiles) {
          try {
            const ext = extOf(file.name);
            const mime = AUDIO_MIME[ext] ?? (file.type.startsWith('audio/') ? file.type : '');
            if (!mime) {
              issues.push({ fileName: file.name, reason: `.${ext || '?'} 不是可识别的音频格式` });
              continue;
            }
            if (!canPlayMime(mime)) {
              issues.push({
                fileName: file.name,
                reason: `当前浏览器不支持 ${ext} 音频解码（Electron 下可换用可解码的 mp3/wav）`,
              });
              continue;
            }

            const id = makeTrackId(file);
            const existing = get().tracks.find((t) => t.id === id);
            if (existing?.url) {
              issues.push({ fileName: file.name, reason: '已经在资料库里了' });
              continue;
            }

            const id3: AudioMeta = await readAudioMeta(file).catch((): AudioMeta => ({}));

            let cover: string | undefined;
            let palette = paletteFromSeed(id);
            if (id3.cover) {
              const small = await smallCoverDataUrl(id3.cover).catch(() => null);
              const extracted = await paletteFromBlob(id3.cover).catch(() => null);
              if (small) cover = small;
              if (extracted) palette = extracted;
            }
            if (!cover) cover = surrogateCover(id);

            const url = URL.createObjectURL(file);
            const duration = await probeDuration(url).catch(() => 0);

            // 同名歌词
            const base = stripExt(file.name).toLowerCase();
            let lrcFile = lrcMap.get(base);
            // 只丢了一个音频 + 一个歌词时，允许文件名不同
            if (!lrcFile && audioFiles.length === 1 && lrcFiles.length === 1) {
              lrcFile = lrcFiles[0];
            }

            let lrcText: string | undefined;
            if (lrcFile) {
              try {
                const raw = await readText(lrcFile);
                if (raw.trim()) {
                  lrcText = raw;
                  consumedLrc.add(lrcFile.name);
                  matchedLyrics += 1;
                }
              } catch {
                issues.push({ fileName: lrcFile.name, reason: '歌词文件读取失败' });
              }
            }

            const parsed = lrcText ? parseLrc(lrcText) : null;

            const track: Track = {
              id,
              title: id3.title || parsed?.meta.title || stripExt(file.name),
              artist: id3.artist || parsed?.meta.artist || '未知歌手',
              album: id3.album || parsed?.meta.album || '',
              duration,
              fileName: file.name,
              fileSize: file.size,
              mime,
              cover,
              palette,
              lrcText,
              lrcName: lrcFile?.name,
              url,
              source: 'local',
              addedAt: Date.now(),
            };

            pending.push(track);
          } catch (error) {
            issues.push({
              fileName: file.name,
              reason: error instanceof Error ? error.message : '读取文件时出错',
            });
          } finally {
            set((state) => ({
              importing: state.importing
                ? { ...state.importing, done: state.importing.done + 1 }
                : null,
            }));
          }
        }

        // 落库：已存在但未加载（上个会话的残留）的条目就地恢复，保留收藏/歌单归属
        if (pending.length) {
          const byId = new Map(pending.map((t) => [t.id, t]));
          const merged = get().tracks.map((t) => {
            const fresh = byId.get(t.id);
            if (!fresh) return t;
            byId.delete(t.id);
            return { ...t, ...fresh, addedAt: t.addedAt };
          });
          const created = Array.from(byId.values());
          set({ tracks: [...created, ...merged] });
        }

        // 只导入歌词：先按同名曲目挂，找不到就挂到「当前播放」那首
        for (const [base, file] of lrcMap) {
          if (consumedLrc.has(file.name)) continue;
          let target = get().tracks.find((t) => stripExt(t.fileName).toLowerCase() === base);
          if (!target && lyricFallbackId) {
            target = get().tracks.find((t) => t.id === lyricFallbackId);
          }
          if (!target) {
            issues.push({ fileName: file.name, reason: '没有找到同名音频文件' });
            continue;
          }
          try {
            const raw = await readText(file);
            if (!raw.trim()) {
              issues.push({ fileName: file.name, reason: '歌词文件是空的' });
              continue;
            }
            set({
              tracks: get().tracks.map((t) =>
                t.id === target.id
                  ? { ...t, lrcText: raw, lrcName: file.name, title: t.title, artist: t.artist }
                  : t,
              ),
            });
            consumedLrc.add(file.name);
            matchedLyrics += 1;
          } catch {
            issues.push({ fileName: file.name, reason: '歌词文件读取失败' });
          }
        }

        set({ importing: null });
        return { added: pending.length, matchedLyrics, issues };
      },

      async addRemote(data) {
        const id = `t-${hashHex(data.sourceId)}`;
        const existing = get().tracks.find((t) => t.id === id);

        let cover = data.cover;
        let palette = paletteFromSeed(id);
        if (cover) {
          try {
            // 在线封面能拿到像素就取主色，拿不到（CORS）就退回按 id 生成的稳定配色
            const response = await fetch(cover, { mode: 'cors' });
            if (response.ok) {
              const blob = await response.blob();
              const extracted = await paletteFromBlob(blob);
              if (extracted) palette = extracted;
            }
          } catch {
            // 忽略取色失败
          }
        } else {
          cover = surrogateCover(id);
        }

        const duration = await probeDuration(data.audioUrl).catch(() => 0);

        const track: Track = {
          id,
          title: data.title,
          artist: data.artist,
          album: data.album ?? '',
          duration,
          fileName: data.title,
          fileSize: 0,
          mime: 'audio/mpeg',
          cover,
          palette,
          lrcText: data.lrcText,
          lrcName: data.lrcName,
          url: data.audioUrl,
          source: 'link',
          remoteId: data.sourceId,
          addedAt: existing?.addedAt ?? Date.now(),
        };

        if (existing) {
          set({ tracks: get().tracks.map((t) => (t.id === id ? { ...t, ...track } : t)) });
        } else {
          set({ tracks: [track, ...get().tracks] });
        }

        return track;
      },

      upsertTracks(incoming) {
        if (!incoming.length) return;
        const prev = get().tracks;
        const index = new Map(prev.map((t, i) => [t.id, i]));
        const next = [...prev];
        const fresh: Track[] = [];
        for (const track of incoming) {
          const at = index.get(track.id);
          if (at === undefined) {
            fresh.push(track);
            continue;
          }
          const old = next[at];
          next[at] = {
            ...old,
            ...track,
            // 已经解析过的地址、歌词、主色不要被空值冲掉
            url: old.url || track.url,
            lrcText: old.lrcText || track.lrcText,
            resolvedAt: old.resolvedAt,
            palette: old.palette ?? track.palette,
            addedAt: old.addedAt,
          };
        }
        set({ tracks: fresh.length ? [...next, ...fresh] : next });
      },

      updateTrack(id, patch) {
        set({
          tracks: get().tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        });
      },

      invalidateOnlineMedia() {
        set({
          tracks: get().tracks.map((t) =>
            isOnlineSource(t.source) ? { ...t, resolvedAt: undefined } : t,
          ),
        });
      },

      removeTrack(id) {
        const track = get().tracks.find((t) => t.id === id);
        if (track?.url?.startsWith('blob:')) URL.revokeObjectURL(track.url);
        set({
          tracks: get().tracks.filter((t) => t.id !== id),
          favorites: get().favorites.filter((f) => f !== id),
          playlists: get().playlists.map((p) => ({
            ...p,
            trackIds: p.trackIds.filter((t) => t !== id),
          })),
        });
      },

      toggleFavorite(id) {
        const has = get().favorites.includes(id);
        set({ favorites: has ? get().favorites.filter((f) => f !== id) : [id, ...get().favorites] });
        return !has;
      },

      attachLyric(trackId, text, name) {
        const raw = text.replace(/^\uFEFF/, '');
        if (!raw.trim()) return false;
        if (!get().tracks.some((t) => t.id === trackId)) return false;
        set({
          tracks: get().tracks.map((t) =>
            t.id === trackId ? { ...t, lrcText: raw, lrcName: name } : t,
          ),
        });
        return true;
      },

      createPlaylist(name) {
        const trimmed = name.trim() || '新歌单';
        const playlist: Playlist = {
          id: `p-${hashHex(`${trimmed}:${Date.now()}`)}`,
          name: trimmed,
          trackIds: [],
          createdAt: Date.now(),
        };
        set({ playlists: [...get().playlists, playlist] });
        return playlist;
      },

      deletePlaylist(id) {
        set({ playlists: get().playlists.filter((p) => p.id !== id) });
      },

      renamePlaylist(id, name) {
        const trimmed = name.trim();
        if (!trimmed) return;
        set({
          playlists: get().playlists.map((p) => (p.id === id ? { ...p, name: trimmed } : p)),
        });
      },

      addToPlaylist(playlistId, trackId) {
        const playlist = get().playlists.find((p) => p.id === playlistId);
        if (!playlist) return 'missing';
        if (playlist.trackIds.includes(trackId)) return 'duplicate';
        set({
          playlists: get().playlists.map((p) =>
            p.id === playlistId ? { ...p, trackIds: [...p.trackIds, trackId] } : p,
          ),
        });
        return 'added';
      },

      removeFromPlaylist(playlistId, trackId) {
        set({
          playlists: get().playlists.map((p) =>
            p.id === playlistId ? { ...p, trackIds: p.trackIds.filter((t) => t !== trackId) } : p,
          ),
        });
      },
    }),
    {
      name: 'annai.library.v1',
      version: 1,
      partialize: (state) => ({
        // 本地文件：Object URL 与歌词原文都是会话级的，刷新后由重新导入恢复
        // 在线曲目：地址、封面、歌词都可以持久化，刷新后仍能直接播
        tracks: state.tracks.map((track) => {
          // 本地文件：Object URL 与歌词原文都是会话级的，刷新后由重新导入恢复
          // 在线曲目：播放地址有时效，刷新后重新解析，只留元数据
          if (track.source === 'link') return track;
          const { url, lrcText, resolvedAt, ...rest } = track;
          return rest;
        }),
        playlists: state.playlists,
        favorites: state.favorites,
      }),
    },
  ),
);
