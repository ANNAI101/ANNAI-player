import { useRef, useCallback } from 'react';

/**
 * 歌词时间轴只在 timeupdate 时刷新（约 4 次/秒），
 * 直接拿它做动画会出现「一格一格跳」。
 * 这里把最后一次已知进度和它到达的帧时间记下来，
 * 播放时用 rAF 的高精度时间往前推，得到 60fps 的顺滑进度。
 */
export function useLyricClock(position: number, playing: boolean) {
  const store = useRef({
    base: position,
    at: typeof performance === 'undefined' ? 0 : performance.now(),
    playing,
  });

  if (store.current.base !== position) {
    store.current.base = position;
    store.current.at = typeof performance === 'undefined' ? 0 : performance.now();
  }
  // 从暂停切到播放时重置锚点，否则会拿很久以前的帧时间去补，歌词先冲一下
  if (playing && !store.current.playing) {
    store.current.at = typeof performance === 'undefined' ? 0 : performance.now();
  }
  store.current.playing = playing;

  // 稳定引用：内部只读 store，不会因为重渲染打断已经跑起来的帧循环
  const read = useCallback((now: number) => {
    const clock = store.current;
    if (!clock.playing || !clock.at) return clock.base;
    const drift = Math.max(0, now - clock.at) / 1000;
    // 万一 timeupdate 卡住，最多往前补 0.9s，避免一路跑飞
    return clock.base + Math.min(0.9, drift);
  }, []);

  return read;
}