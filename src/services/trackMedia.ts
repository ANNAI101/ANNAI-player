import { fetchLyric, fetchSongUrl } from './neteaseApi';
import { platformOfSource } from './platforms';
import { useLibraryStore } from '../store/useLibraryStore';
import { QUALITY_BR, useSettingsStore } from '../store/useSettingsStore';
import type { Track } from '../types';

/** 播放地址带时效，超过这个时间就当过期 */
const FRESH_MS = 10 * 60 * 1000;

const inflight = new Map<string, Promise<Track>>();

export function needsResolve(track: Track | null | undefined): boolean {
  const platform = platformOfSource(track?.source);
  if (!track || !platform || !track.remoteId) return false;
  // Spotify 不提供音频流，不需要（也没法）解析地址
  if (platform === 'spotify') return false;
  if (!track.url) return true;
  return !track.resolvedAt || Date.now() - track.resolvedAt > FRESH_MS;
}

/** 取播放地址 + 歌词，写回资料库；同一首并发只发一次请求 */
export function resolveTrackMedia(id: string): Promise<Track> {
  const running = inflight.get(id);
  if (running) return running;

  const task = (async () => {
    const track = useLibraryStore.getState().tracks.find((t) => t.id === id);
    if (!track) throw new Error('这首歌不在资料库里');
    if (!track.remoteId) throw new Error('这首歌没有在线标识');
    const platform = platformOfSource(track.source);
    if (!platform) throw new Error('这首歌没有在线来源');

    const [urlResult, lyricResult] = await Promise.allSettled([
      fetchSongUrl(track.remoteId, QUALITY_BR[useSettingsStore.getState().quality], platform),
      fetchLyric(track.remoteId, platform),
    ]);

    if (urlResult.status === 'rejected') {
      throw urlResult.reason instanceof Error ? urlResult.reason : new Error('取播放地址失败');
    }
    const url = urlResult.value;
    const lrcText =
      lyricResult.status === 'fulfilled' && lyricResult.value.trim()
        ? lyricResult.value
        : track.lrcText;

    const patch: Partial<Track> = { url, lrcText, resolvedAt: Date.now() };
    useLibraryStore.getState().updateTrack(id, patch);
    return { ...track, ...patch };
  })();

  inflight.set(id, task);
  task.finally(() => inflight.delete(id)).catch(() => {});
  return task;
}
