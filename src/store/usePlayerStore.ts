import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { LyricPreset, RepeatMode } from '../types';
import { audioController } from '../audio/controller';
import { isOnlineSource } from '../services/platforms';
import { useLibraryStore } from './useLibraryStore';

interface Notice {
  id: number;
  text: string;
}

export interface PlayerStore {
  /* 播放 */
  queue: string[];
  index: number;
  isPlaying: boolean;
  position: number;
  duration: number;
  srcUrl: string;
  playToken: number;
  /** 在线曲目正在取播放地址 */
  resolving: boolean;

  /* 设置（持久化） */
  volume: number;
  muted: boolean;
  repeat: RepeatMode;
  shuffle: boolean;
  lyricPreset: LyricPreset;
  wordByWord: boolean;
  /** 歌词偏移，秒。正值表示歌词提前 */
  lyricOffset: number;
  /** 睡眠定时的到点时间戳；null 表示没开 */
  sleepAt: number | null;

  notice: Notice | null;

  playIds: (ids: string[], startId?: string) => void;
  playTrack: (id: string) => void;
  toggle: () => void;
  setPlaying: (playing: boolean) => void;
  /** 在线曲目的地址/歌词取回来之后，把当前这首真正装进 audio */
  reloadCurrent: () => void;
  /** 播放失败时重新取流；本地音频则直接重建当前音频元素 */
  retryCurrent: () => void;
  setResolving: (resolving: boolean) => void;
  next: (auto?: boolean) => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setPosition: (seconds: number) => void;
  setDuration: (seconds: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  setMuted: (muted: boolean) => void;
  cycleRepeat: () => void;
  toggleShuffle: () => void;
  setPreset: (preset: LyricPreset) => void;
  toggleWordByWord: () => void;
  setLyricOffset: (seconds: number) => void;
  setSleepTimer: (minutes: number | null) => void;
  enqueue: (id: string) => void;
  removeFromQueue: (index: number) => void;
  moveInQueue: (from: number, to: number) => void;
  clearQueue: () => void;
  pushNotice: (text: string) => void;
}

export const usePlayerStore = create<PlayerStore>()(
  persist(
    (set, get) => {
      let noticeSeq = 0;
      let noticeTimer: number | undefined;

      /** 从队列里的第 i 首开始播放 */
      const startIndex = (i: number, ids?: string[]) => {
        const queue = ids ?? get().queue;
        if (i < 0 || i >= queue.length) return;

        const id = queue[i];
        const track = useLibraryStore.getState().tracks.find((t) => t.id === id);
        if (!track) {
          get().pushNotice('这首曲子已经不在资料库里了');
          return;
        }
        if (!track.url) {
          if (track.source === 'spotify' && track.remoteId) {
            // Spotify 官方不给音频文件，只能跳过去播
            window.open(`https://open.spotify.com/track/${track.remoteId}`, '_blank', 'noopener');
            get().pushNotice('Spotify 曲目已转到官方页面播放');
            return;
          }
          if (!isOnlineSource(track.source) || !track.remoteId) {
            get().pushNotice(`「${track.title}」需要重新导入音频文件才能播放`);
            return;
          }
          // 在线曲目先占位，地址与歌词由 App 里的解析流程补上。
          // 立刻掐掉上一首，否则解析的一两秒里还在放旧歌
          audioController.unload();
          set({
            queue,
            index: i,
            position: 0,
            duration: track.duration || 0,
            isPlaying: true,
            srcUrl: '',
            resolving: true,
            playToken: get().playToken + 1,
          });
          return;
        }

        set({
          queue,
          index: i,
          position: 0,
          duration: track.duration || 0,
          isPlaying: true,
          srcUrl: track.url,
          resolving: false,
          playToken: get().playToken + 1,
        });
      };

      return {
        queue: [],
        index: -1,
        isPlaying: false,
        position: 0,
        duration: 0,
        srcUrl: '',
        playToken: 0,
        resolving: false,

        volume: 0.8,
        muted: false,
        repeat: 'all',
        shuffle: false,
        lyricPreset: 'lizi',
        wordByWord: true,
        lyricOffset: 0,
        sleepAt: null,

        notice: null,

        playIds(ids, startId) {
          const list = ids.filter(Boolean);
          if (!list.length) return;
          const i = startId ? list.indexOf(startId) : 0;
          startIndex(i >= 0 ? i : 0, list);
        },

        playTrack(id) {
          const existing = get().queue.indexOf(id);
          if (existing >= 0) {
            startIndex(existing);
            return;
          }
          const queue = [...get().queue, id];
          startIndex(queue.length - 1, queue);
        },

        toggle() {
          const { srcUrl, isPlaying, queue, index } = get();
          if (!srcUrl) {
            if (queue.length) startIndex(index >= 0 ? index : 0);
            return;
          }
          set({ isPlaying: !isPlaying });
        },

        setPlaying(playing) {
          set({ isPlaying: playing });
        },

        reloadCurrent() {
          const { queue, index, isPlaying } = get();
          const id = queue[index];
          const track = id ? useLibraryStore.getState().tracks.find((t) => t.id === id) : null;
          if (!track?.url) return;
          set({
            srcUrl: track.url,
            playToken: get().playToken + 1,
            position: 0,
            duration: track.duration || get().duration,
            resolving: false,
            isPlaying,
          });
        },

        retryCurrent() {
          const { queue, index } = get();
          const id = queue[index];
          const track = id ? useLibraryStore.getState().tracks.find((item) => item.id === id) : null;
          if (!track) return;

          if (track.source === 'spotify' && track.remoteId) {
            window.open(`https://open.spotify.com/track/${track.remoteId}`, '_blank', 'noopener');
            get().pushNotice('Spotify 曲目已转到官方页面播放');
            return;
          }

          if (isOnlineSource(track.source) && track.remoteId) {
            audioController.unload();
            useLibraryStore.getState().updateTrack(track.id, { url: '', resolvedAt: 0 });
            set({
              srcUrl: '',
              position: 0,
              resolving: true,
              isPlaying: true,
              playToken: get().playToken + 1,
            });
            return;
          }

          if (!track.url) {
            get().pushNotice('这首歌暂时没有可重试的播放地址');
            return;
          }
          set({
            srcUrl: track.url,
            position: 0,
            resolving: false,
            isPlaying: true,
            playToken: get().playToken + 1,
          });
        },

        setResolving(resolving) {
          set({ resolving });
        },

        next(auto = false) {
          const { queue, index, repeat, shuffle } = get();
          if (!queue.length) return;

          if (auto && repeat === 'one') {
            set({ position: 0 });
            audioController.seek(0);
            void audioController.play();
            return;
          }

          if (shuffle && queue.length > 1) {
            let target = index;
            for (let guard = 0; guard < 24 && target === index; guard++) {
              target = Math.floor(Math.random() * queue.length);
            }
            startIndex(target);
            return;
          }

          if (index + 1 < queue.length) {
            startIndex(index + 1);
          } else if (repeat === 'all' || !auto) {
            startIndex(0);
          } else {
            set({ isPlaying: false, position: 0 });
            audioController.pause();
          }
        },

        prev() {
          if (get().position > 3) {
            get().seek(0);
            return;
          }
          const { queue, index } = get();
          if (!queue.length) return;
          startIndex(index - 1 < 0 ? queue.length - 1 : index - 1);
        },

        seek(seconds) {
          const total = get().duration;
          const target = Math.min(Math.max(0, seconds), total > 0 ? total : seconds);
          set({ position: target });
          audioController.seek(target);
        },

        setPosition(seconds) {
          set({ position: seconds });
        },

        setDuration(seconds) {
          if (Number.isFinite(seconds) && seconds > 0) set({ duration: seconds });
        },

        setVolume(volume) {
          const next = Math.min(1, Math.max(0, volume));
          set({ volume: next, muted: false });
        },

        toggleMute() {
          set({ muted: !get().muted });
        },

        setMuted(muted) {
          set({ muted });
        },

        cycleRepeat() {
          const order: RepeatMode[] = ['off', 'all', 'one'];
          const nextMode = order[(order.indexOf(get().repeat) + 1) % order.length];
          set({ repeat: nextMode });
          get().pushNotice(
            nextMode === 'off' ? '播放模式：顺序播放' : nextMode === 'all' ? '播放模式：列表循环' : '播放模式：单曲循环',
          );
        },

        toggleShuffle() {
          const shuffle = !get().shuffle;
          set({ shuffle });
          get().pushNotice(shuffle ? '随机播放：开' : '随机播放：关');
        },

        setPreset(preset) {
          set({ lyricPreset: preset });
        },

        toggleWordByWord() {
          set({ wordByWord: !get().wordByWord });
        },

        setLyricOffset(seconds) {
          set({ lyricOffset: Math.max(-5, Math.min(5, seconds)) });
        },

        setSleepTimer(minutes) {
          if (minutes === null) {
            set({ sleepAt: null });
            return;
          }
          const ms = Math.max(1, Math.round(minutes)) * 60_000;
          set({ sleepAt: Date.now() + ms });
          get().pushNotice(`睡眠定时：${Math.round(minutes)} 分钟后暂停`);
        },

        enqueue(id) {
          if (get().queue.includes(id)) {
            get().pushNotice('已经在播放队列里了');
            return;
          }
          set({ queue: [...get().queue, id] });
          get().pushNotice('已加入播放队列');
        },

        removeFromQueue(index) {
          const { queue, index: current, isPlaying } = get();
          if (index < 0 || index >= queue.length) return;
          const nextQueue = queue.filter((_, i) => i !== index);
          if (index === current) {
            set({ queue: nextQueue, position: 0 });
            audioController.pause();
            if (nextQueue.length) {
              startIndex(Math.min(index, nextQueue.length - 1), nextQueue);
              if (!isPlaying) set({ isPlaying: false });
            } else {
              set({ index: -1, isPlaying: false, srcUrl: '' });
            }
            return;
          }
          set({
            queue: nextQueue,
            index: index < current ? current - 1 : current,
          });
        },

        moveInQueue(from, to) {
          const { queue, index } = get();
          if (from === to || from < 0 || to < 0) return;
          if (from >= queue.length || to >= queue.length) return;
          const nextQueue = queue.slice();
          const [moved] = nextQueue.splice(from, 1);
          nextQueue.splice(to, 0, moved);

          // 当前播放项的下标要跟着挪，否则会串到别的歌
          let nextIndex = index;
          if (index === from) nextIndex = to;
          else if (from < index && to >= index) nextIndex = index - 1;
          else if (from > index && to <= index) nextIndex = index + 1;

          set({ queue: nextQueue, index: nextIndex });
        },

        clearQueue() {
          set({ queue: [], index: -1, isPlaying: false, srcUrl: '', position: 0, duration: 0 });
          audioController.pause();
        },

        pushNotice(text) {
          noticeSeq += 1;
          set({ notice: { id: noticeSeq, text } });
          if (noticeTimer) window.clearTimeout(noticeTimer);
          noticeTimer = window.setTimeout(() => set({ notice: null }), 3600);
        },
      };
    },
    {
      name: 'annai.player.v1',
      version: 1,
      /* 样式精简后，旧存档里被删掉的传统样式重置为 LIZI（focus 作为内部兜底保留） */
      merge: (persisted, current) => {
        const merged = { ...current, ...(persisted as Partial<PlayerStore>) };
        if (merged.lyricPreset !== 'focus' && merged.lyricPreset !== 'lizi') {
          merged.lyricPreset = 'lizi';
        }
        return merged;
      },
      partialize: (state) => ({
        queue: state.queue,
        index: state.index,
        volume: state.volume,
        muted: state.muted,
        repeat: state.repeat,
        shuffle: state.shuffle,
        lyricPreset: state.lyricPreset,
        wordByWord: state.wordByWord,
        lyricOffset: state.lyricOffset,
      }),
    },
  ),
);
