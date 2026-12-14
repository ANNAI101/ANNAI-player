/**
 * LIZI 粒子舞台桥接层。
 *
 * 把 annai-player 的曲目 / 逐字歌词 / 播放进度 / 频谱能量，
 * 按 LIZI 的 __c100 postMessage 协议推给 public/lizi/ 下的单文件舞台页。
 * 舞台页本身一字未改，跑在 iframe 里，自带 canvas、rAF 与逐字动画。
 *
 * 协议（与 lizi-stages/host.mjs 一致）：
 *   宿主 → 舞台： init { song, accent, lines, duration }
 *                tick { time, playing }
 *                beat { index, level }
 *                live { bpm, level, bass, mid, treble, playing }
 *                setting { key, value }
 *   舞台 → 宿主： ready / request-init / key / activity
 */
import { memo, useEffect, useRef, useState } from 'react';
import type { LyricLine, Track } from '../types';
import { LIZI_BASE, LIZI_STAGES } from '../liziStages';
import { audioAnalyzer } from '../audio/analyzer';
import { usePlayerStore } from '../store/usePlayerStore';

/** 拖拽视角的舞台需要接收指针事件（其余舞台 pointer-events:none 让手势穿透） */
const DRAG_STAGE_IDS = new Set([
  '012', '067', '504', '505', '510', '524', '542', '552',
  '557', '580', '582', '603', '604', '614', '617', '621',
]);

/** 背景很空、适合透出宿主背景的舞台 */
const TRANSPARENT_STAGE_IDS = new Set([
  '001', '002', '008', '010', '012', '027', '048', '099', '490', '508',
]);

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** 解析 CSS 颜色为 [r,g,b]，LIZI 舞台 init 需要 RGB 数组 */
function rgbFromCss(css: string | undefined): [number, number, number] {
  if (!css) return [150, 165, 255];
  const m = String(css).match(/rgba?\(([^)]+)\)/i);
  if (m) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    if (p.length >= 3 && p.every(Number.isFinite)) {
      return [Math.round(p[0]), Math.round(p[1]), Math.round(p[2])];
    }
  }
  const hex = String(css).trim().match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (h.length >= 6) {
      return [
        parseInt(h.slice(0, 2), 16),
        parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16),
      ];
    }
  }
  return [150, 165, 255];
}

/** annai LyricLine[].words[{t,text}] → LIZI chars[{c,t,kw,kc}] */
function toLiziLines(lines: LyricLine[]) {
  return lines.map((line, i) => {
    const next = lines[i + 1];
    const t = Number.isFinite(line.time) ? line.time : 0;
    let end = Number.isFinite(line.end) ? line.end : 0;
    if (!(end > t)) end = next && Number.isFinite(next.time) ? next.time : t + 6;
    const dur = Math.max(0.4, end - t);
    const words = line.words || [];
    const span = dur;
    const perWord = words.length ? span / words.length : 0;
    const chars: Array<{ c: string; t: number; kw: number; kc: string }> = [];
    words.forEach((w, wi) => {
      const glyphs = Array.from(w.text || '');
      const ws = t + perWord * wi;
      const step = glyphs.length > 1 ? perWord / glyphs.length : 0;
      glyphs.forEach((c, ci) => {
        if (!c || /\s/u.test(c)) return;
        chars.push({ c, t: +(ws + step * ci).toFixed(3), kw: 0, kc: '' });
      });
    });
    return {
      t: +t.toFixed(3),
      dur: +dur.toFixed(3),
      text: String(line.text || ''),
      chars: chars.length ? chars : null,
    };
  });
}

export interface LiziStageProps {
  /** 舞台 id（对应 LIZI_STAGES） */
  stageId: string;
  track: Track | null;
  lines: LyricLine[];
  /** 歌词时间偏移（用户偏移 + LRC offset），进度由舞台自己按固定频率读取 */
  timeOffset: number;
  /** 播放总时长（秒） */
  duration: number;
  isPlaying: boolean;
  /** 封面主色（CSS 颜色） */
  accent: string;
  /** 是否减少动态效果（全局精简动效） */
  reduceMotion: boolean;
  /** LIZI 画质：true=轻量（降分辨率/降频/关抖动） */
  lite: boolean;
}

type QualityMode = 'full' | 'lite' | 'auto';

/** 记住每个 iframe 的原始 DPR，避免多次降档后拿覆盖值当原生值。 */
const nativeDpr = new WeakMap<Window, number>();

/** 在同源 iframe 内切换渲染档位：轻量压到 1x，自动降载再压到 0.9x。
 *  舞台在 resize 时重读 devicePixelRatio，所以覆盖后发一次 resize 即可重算。 */
function applyStageQuality(frame: HTMLIFrameElement | null, mode: QualityMode) {
  if (!frame) return;
  try {
    const win = frame.contentWindow as Window & { devicePixelRatio?: number };
    if (!win) return;
    let native = nativeDpr.get(win);
    if (native === undefined) {
      native = win.devicePixelRatio || 1;
      nativeDpr.set(win, native);
    }
    const target = mode === 'full' ? native : mode === 'auto' ? Math.min(native, 0.9) : Math.min(native, 1);
    let changed = false;
    if (target < native) {
      if (win.devicePixelRatio !== target) {
        Object.defineProperty(win, 'devicePixelRatio', { value: target, configurable: true });
        changed = true;
      }
    } else if (Object.prototype.hasOwnProperty.call(win, 'devicePixelRatio')) {
      delete (win as { devicePixelRatio?: number }).devicePixelRatio;
      changed = true;
    }
    // 只有分辨率真的变化时才触发 resize。初次加载强制 resize 会让舞台
    // 重建一次画布，正是打开瞬间卡顿的来源之一。
    if (changed) win.dispatchEvent(new Event('resize'));
  } catch {
    /* 未就绪 / 跨域：跳过 */
  }
}

export const LiziStage = memo(function LiziStage({
  stageId,
  track,
  lines,
  timeOffset,
  duration,
  isPlaying,
  accent,
  reduceMotion,
  lite,
}: LiziStageProps) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const readyRef = useRef(false);
  const lastInitSigRef = useRef('');
  const revealTimerRef = useRef<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [revealed, setRevealed] = useState(false);
  /** 检测到持续掉帧后自动降一档，避免重舞台在低配机器上拖慢整个全屏 */
  const [autoTuned, setAutoTuned] = useState(false);
  // 轻量 = 画质开关选轻量、全局精简动效，或运行时自动降载
  const lowPower = lite || reduceMotion;
  const effectiveLowPower = lowPower || autoTuned;
  // 用 ref 保存最新 props，避免定时器闭包读到旧值
  const propsRef = useRef({ timeOffset, duration, isPlaying, track, lines, accent, lowPower: effectiveLowPower });
  propsRef.current = { timeOffset, duration, isPlaying, track, lines, accent, lowPower: effectiveLowPower };

  const stage = LIZI_STAGES.find((s) => s.id === stageId) ?? LIZI_STAGES[0];
  const transparent = TRANSPARENT_STAGE_IDS.has(stage.id);
  const draggable = DRAG_STAGE_IDS.has(stage.id);
  const qualityMode: QualityMode = !effectiveLowPower ? 'full' : lowPower ? 'lite' : 'auto';

  // 舞台页加载完成后标记就绪，并按当前画质档位设置 DPR。
  const onFrameLoad = () => {
    setLoaded(true);
    applyStageQuality(frameRef.current, qualityMode);
    // 先让舞台在遮罩后实际绘制一小段时间，再揭开，避免首帧编译造成可见卡顿
    if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
    revealTimerRef.current = window.setTimeout(() => {
      setRevealed(true);
      revealTimerRef.current = null;
    }, 110);
  };

  // 画质开关切换时不重建 iframe，动态重应用 DPR + 镜头抖动开关。
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !loaded) return;
    applyStageQuality(frame, qualityMode);
    try {
      frame.contentWindow?.postMessage(
        { __c100: 1, type: 'setting', payload: { key: 'shake', value: !effectiveLowPower } },
        '*',
      );
    } catch {
      /* ignore */
    }
  }, [qualityMode, effectiveLowPower, loaded, stage.id]);

  // 换舞台或用户主动改画质时，重新获得一次自动检测的机会。
  useEffect(() => {
    setAutoTuned(false);
  }, [stage.id, lite, reduceMotion]);

  // 加载后观察约 2 秒 rAF 帧率；低于 46fps 自动降载。只在高清档检测。
  useEffect(() => {
    if (!loaded || lowPower || autoTuned) return;
    let raf = 0;
    let cancelled = false;
    let started = 0;
    let frames = 0;

    const begin = () => {
      if (cancelled) return;
      const sample = (ts: number) => {
        if (cancelled) return;
        if (!started) {
          started = ts;
          frames = 0;
        }
        frames++;
        const elapsed = ts - started;
        if (elapsed >= 1800) {
          const fps = (frames * 1000) / elapsed;
          if (fps < 46) setAutoTuned(true);
          return;
        }
        raf = requestAnimationFrame(sample);
      };
      raf = requestAnimationFrame(sample);
    };

    // 跳过加载后最初 1.1 秒的编译/纹理上传高峰
    const settle = window.setTimeout(begin, 1100);
    return () => {
      cancelled = true;
      window.clearTimeout(settle);
      cancelAnimationFrame(raf);
    };
  }, [loaded, lowPower, autoTuned, stage.id]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    readyRef.current = false;
    setLoaded(false);
    setRevealed(false);
    lastInitSigRef.current = '';

    const post = (type: string, payload: unknown) => {
      try {
        frame.contentWindow?.postMessage({ __c100: 1, type, payload }, '*');
      } catch {
        /* 页面导航中 */
      }
    };

    const pushInit = () => {
      const p = propsRef.current;
      const t = p.track;
      post('init', {
        song: t
          ? {
              id: t.id,
              name: t.title || '',
              album: t.album || '',
              artists: t.artist || '',
              cover: t.cover || '',
            }
          : null,
        accent: rgbFromCss(p.accent),
        lines: toLiziLines(p.lines || []),
        duration: p.duration || t?.duration || 0,
      });
      // 画质档位随 init 一并同步（部分舞台只在此刻接收 setting）
      post('setting', { key: 'shake', value: !p.lowPower });
    };

    let resend1 = 0;
    let resend2 = 0;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      const d = e.data;
      if (!d || d.__c100 !== 1) return;
      if (d.type === 'ready') {
        readyRef.current = true;
        pushInit();
        // ready 后两次补发，兼容「先 announce 后挂监听」的舞台页
        window.clearTimeout(resend1);
        window.clearTimeout(resend2);
        resend1 = window.setTimeout(pushInit, 900);
        resend2 = window.setTimeout(pushInit, 2600);
      } else if (d.type === 'request-init') {
        pushInit();
      }
      // key / activity 由舞台主动发出，当前宿主无需响应
    };
    window.addEventListener('message', onMessage);

    // 尝试接入真实频谱（同源音源才成功，跨域自动走合成）
    audioAnalyzer.attach();

    let lastTick = 0;
    let lastLive = 0;
    let lastBeatIndex = -1;

    // 不用 60Hz rAF 空转调度：tick 固定 10Hz、live 固定 5Hz，轻量档再减半。
    // 舞台自己负责帧内插值，宿主只负责按节奏送数据。
    const publishTick = () => {
      if (!readyRef.current || document.visibilityState === 'hidden') return;
      const p = propsRef.current;
      const now = performance.now();
      if (now - lastTick < (p.lowPower ? 150 : 100)) return;
      lastTick = now;
      const position = usePlayerStore.getState().position || 0;
      post('tick', { time: position + p.timeOffset, playing: p.isPlaying });
    };

    const publishLive = () => {
      if (!readyRef.current || document.visibilityState === 'hidden') return;
      const p = propsRef.current;
      if (!p.isPlaying) return;
      const now = performance.now();
      const interval = p.lowPower ? 300 : 200;
      if (now - lastLive < interval) return;
      const elapsed = lastLive ? now - lastLive : interval;
      lastLive = now;
      const bands = audioAnalyzer.sample(true, elapsed);
      post('live', {
        bpm: 0,
        level: clamp01(bands.level),
        bass: clamp01(bands.bass),
        mid: clamp01(bands.mid),
        treble: clamp01(bands.treble),
        playing: true,
      });
      // 只在节拍序号真正变化时发送 beat/kick，避免每 200ms 重复触发震动和滤镜。
      if (bands.beatIndex !== lastBeatIndex) {
        lastBeatIndex = bands.beatIndex;
        post('beat', { index: bands.beatIndex, level: clamp01(bands.bass) });
        // 新款舞台（如 #688 放心）监听 kick 的瞬态能量，而不是普通 beat
        post('kick', { level: clamp01(bands.bass), energy: clamp01(bands.level) });
      }
    };

    const tickTimer = window.setInterval(publishTick, 100);
    const liveTimer = window.setInterval(publishLive, 180);
    // 立即推一帧，暂停状态下也能把时间同步到当前进度
    publishTick();

    return () => {
      window.clearInterval(tickTimer);
      window.clearInterval(liveTimer);
      window.clearTimeout(resend1);
      window.clearTimeout(resend2);
      if (revealTimerRef.current) {
        window.clearTimeout(revealTimerRef.current);
        revealTimerRef.current = null;
      }
      window.removeEventListener('message', onMessage);
      audioAnalyzer.detach();
    };
  }, [stage.id]);

  // 曲目 / 歌词 / 封面色变化时补推一次 init（无需重建 iframe）。
  // 用签名比对而非直接依赖 lines 引用：App 每次进度更新都会重渲染，
  // 无歌词时 `?? []` 会产生新数组，直接依赖会导致每帧重推 init 把舞台重置。
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !readyRef.current) return;
    const list = lines || [];
    const sig = [
      track?.id || '',
      list.length,
      list[0]?.time ?? 0,
      list[list.length - 1]?.time ?? 0,
      accent,
      duration,
    ].join('|');
    if (sig === lastInitSigRef.current) return;
    lastInitSigRef.current = sig;
    try {
      frame.contentWindow?.postMessage(
        {
          __c100: 1,
          type: 'init',
          payload: {
            song: track
              ? { id: track.id, name: track.title, album: track.album, artists: track.artist, cover: track.cover || '' }
              : null,
            accent: rgbFromCss(accent),
            lines: toLiziLines(list),
            duration: duration || track?.duration || 0,
          },
        },
        '*',
      );
    } catch {
      /* ignore */
    }
  }, [track, lines, accent, duration]);

  return (
    <div
      className="absolute inset-0 overflow-hidden"
      style={{ background: transparent ? 'transparent' : '#050508', contain: 'strict' }}
    >
      <iframe
        key={stage.id}
        ref={frameRef}
        title={`LIZI ${stage.name}`}
        src={LIZI_BASE + stage.file}
        scrolling="no"
        allow="autoplay"
        allowTransparency={transparent}
        onLoad={onFrameLoad}
        className="h-full w-full border-0"
        style={{
          display: 'block',
          background: transparent ? 'transparent' : '#000',
          pointerEvents: draggable && !effectiveLowPower ? 'auto' : 'none',
          // 加载完成前不显示，加载后先在遮罩背后绘制首帧，再淡入
          visibility: loaded ? 'visible' : 'hidden',
        }}
      />
      <div
        aria-hidden={revealed}
        className={`pointer-events-none absolute inset-0 grid place-items-center bg-[#050508] transition-opacity duration-200 ${
          revealed ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <div className="flex flex-col items-center gap-3 text-white/50">
          <span
            className="h-7 w-7 animate-spin rounded-full border-2 border-white/15 border-t-white/60"
            style={{ animationDuration: '0.9s' }}
          />
          <span className="text-[11px] tracking-wide">正在加载「{stage.name}」舞台…</span>
        </div>
      </div>
    </div>
  );
});

export default LiziStage;
