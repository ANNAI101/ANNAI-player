/**
 * 唯一的 <audio> 元素控制器。
 * 只依赖浏览器原生能力（Object URL + HTMLAudioElement），
 * 不含任何服务器接口，因此打包进 Electron 也能直接用。
 */

let media: HTMLAudioElement | null = null;

let volume = 1;
let muted = false;
let rampToken = 0;
let fading = false;

type PlayResult = 'ok' | 'blocked' | 'failed';

function ramp(target: number, ms: number, onDone?: () => void) {
  if (!media) {
    onDone?.();
    return;
  }
  if (ms <= 0) {
    media.volume = target;
    onDone?.();
    return;
  }
  const token = ++rampToken;
  fading = true;
  const from = media.volume;
  const started = performance.now();

  const step = () => {
    if (!media || token !== rampToken) return;
    const t = Math.min(1, (performance.now() - started) / ms);
    const eased = 1 - (1 - t) * (1 - t);
    media.volume = from + (target - from) * eased;
    if (t < 1) requestAnimationFrame(step);
    else {
      fading = false;
      onDone?.();
    }
  };
  requestAnimationFrame(step);
}

export const audioController = {
  attach(element: HTMLAudioElement | null) {
    media = element;
    if (media) media.volume = muted ? 0 : volume;
  },

  element(): HTMLAudioElement | null {
    return media;
  },

  load(src: string) {
    if (!media) return;
    media.src = src;
    media.load();
  },

  unload() {
    if (!media) return;
    media.pause();
    media.removeAttribute('src');
    media.load();
  },

  /** 淡入播放；返回是否被浏览器的自动播放策略拦下 */
  async play(fadeMs = 260): Promise<PlayResult> {
    if (!media) return 'failed';
    const target = muted ? 0 : volume;
    if (fadeMs > 0) media.volume = 0;
    ramp(target, fadeMs);
    try {
      await media.play();
      return 'ok';
    } catch (error) {
      if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'AbortError')) {
        return 'blocked';
      }
      return 'failed';
    }
  },

  pause(fadeMs = 180) {
    if (!media) return;
    const el = media;
    ramp(0, fadeMs, () => {
      if (media === el) el.pause();
    });
  },

  seek(seconds: number) {
    if (!media) return;
    // 元数据还没到就写 currentTime，部分内核会抛 InvalidStateError
    if (media.readyState === 0) {
      const el = media;
      const once = () => {
        el.removeEventListener('loadedmetadata', once);
        try {
          el.currentTime = Math.max(0, seconds);
        } catch {
          /* 忽略：极端情况下浏览器仍未就绪 */
        }
      };
      el.addEventListener('loadedmetadata', once);
      return;
    }
    const duration = media.duration;
    const max = Number.isFinite(duration) && duration > 0 ? duration : seconds;
    try {
      media.currentTime = Math.min(Math.max(0, seconds), max);
    } catch {
      /* 同上 */
    }
  },

  setVolume(next: number) {
    volume = Math.min(1, Math.max(0, next));
    if (!media) return;
    if (fading) {
      rampToken++;
      fading = false;
    }
    media.volume = muted ? 0 : volume;
  },

  setMuted(next: boolean) {
    muted = next;
    if (!media) return;
    if (fading) {
      rampToken++;
      fading = false;
    }
    media.volume = muted ? 0 : volume;
  },

  /** 把 MediaError.code 翻译成给人看的话 */
  describeError(code: number | undefined): string {
    switch (code) {
      case 1:
        return '播放被中断';
      case 2:
        return '网络或读取错误，音频数据没有读全';
      case 3:
        return '音频解码失败，文件可能损坏或编码不受支持';
      case 4:
        return '这个格式当前浏览器/内核不支持，试着转成 mp3 或 wav';
      default:
        return '音频加载失败';
    }
  },
};
