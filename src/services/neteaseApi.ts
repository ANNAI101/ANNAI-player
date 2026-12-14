import { activePlatform } from './activePlatform';
import { loadSid } from './platformSessions';
import { platformById, type OnlinePlatformId } from './platforms';

/** 在线曲目（各平台接口已裁成同一套字段，前端不用关心来源差异） */
export interface RemoteSong {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  cover: string;
  /** 列表用的小图（160px），没有时退回 cover */
  coverThumb?: string;
}

export interface RemotePlaylist {
  id: string;
  name: string;
  cover: string;
  count: number;
  creator: string;
  special: number;
  subscribed: boolean;
  description: string;
}

const base = (platform: OnlinePlatformId) => `/api/${platform}`;

function withSid(platform: OnlinePlatformId, params: Record<string, string | number | undefined> = {}): string {
  const search = new URLSearchParams();
  const sid = loadSid(platform);
  if (sid) search.set('sid', sid);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

async function getJson<T>(
  path: string,
  params?: Record<string, string | number | undefined>,
  platform: OnlinePlatformId = activePlatform(),
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(base(platform) + path + withSid(platform, params), { signal: AbortSignal.timeout(20000) });
  } catch {
    throw new Error('本地代理没有响应，确认 npm run dev 还开着');
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!data || typeof data !== 'object') throw new Error('接口返回异常');
  if (data.code === 401) throw new Error(data.message || `${platformById(platform).name} 还没登录`);
  if (data.code !== 200 && data.code !== 404) {
    throw new Error(data.message || `${platformById(platform).name} 接口请求失败`);
  }
  return data as T;
}

/** 账号下全部歌单（网易云用 uid，其余平台由本地代理自己认账号；酷狗没登录时给推荐歌单） */
export async function fetchPlaylists(
  uid?: string,
  platform: OnlinePlatformId = activePlatform(),
): Promise<RemotePlaylist[]> {
  const data = await getJson<{ playlists: RemotePlaylist[] }>('/playlists', { uid }, platform);
  return data.playlists ?? [];
}

export async function fetchPlaylist(
  id: string,
  platform: OnlinePlatformId = activePlatform(),
): Promise<{ playlist: RemotePlaylist; tracks: RemoteSong[] }> {
  const data = await getJson<{ playlist: RemotePlaylist; tracks: RemoteSong[] }>('/playlist', { id }, platform);
  return { playlist: data.playlist, tracks: data.tracks ?? [] };
}

/** 播放地址；会员/下架歌曲会返回 404 与提示。br 为期望码率（128000/192000/320000） */
export async function fetchSongUrl(
  id: string,
  br?: number,
  platform: OnlinePlatformId = activePlatform(),
): Promise<string> {
  const data = await getJson<{ code: number; url?: string; message?: string }>(
    '/song/url',
    { id, br: br && br > 0 ? br : undefined },
    platform,
  );
  if (!data.url) throw new Error(data.message || '这首歌暂时没有可播放的地址');
  return data.url;
}

export async function fetchLyric(id: string, platform: OnlinePlatformId = activePlatform()): Promise<string> {
  const data = await getJson<{ lrc?: string }>('/song/lyric', { id }, platform);
  return data.lrc ?? '';
}

export async function searchSongs(
  keyword: string,
  limit = 30,
  platform: OnlinePlatformId = activePlatform(),
): Promise<RemoteSong[]> {
  const data = await getJson<{ songs: RemoteSong[] }>('/search', { q: keyword, limit }, platform);
  return data.songs ?? [];
}

/** 私人精选：每日推荐歌曲 + 私人推荐歌单，按登录账号算（QQ/酷狗/Spotify 为空，用歌单页兜底） */
export interface FeaturedPayload {
  daily: RemoteSong[];
  playlists: RemotePlaylist[];
}

export async function fetchFeatured(platform: OnlinePlatformId = activePlatform()): Promise<FeaturedPayload> {
  const data = await getJson<Partial<FeaturedPayload>>('/featured', {}, platform);
  return { daily: data.daily ?? [], playlists: data.playlists ?? [] };
}
