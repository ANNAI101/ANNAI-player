/**
 * 音频频谱分析器：给 LIZI 粒子舞台提供实时节拍/频段能量。
 *
 * 设计要点：
 * - 只对「同源」音源（本地文件 blob:、data:、或同站 URL）用真实 Web Audio 分析。
 *   网易云 CDN 直链跨域，createMediaElementSource 会被 CORS 污染成静音，
 *   那样会破坏播放——所以跨域音源绝不接管音频元素，改用合成节拍。
 * - 统一输出 { level, bass, mid, treble, beat }，舞台层无需关心来源。
 * - 分析链路（AudioContext / source 节点）按需创建，且一个 audio 元素只接一次。
 */

import { audioController } from './controller';

interface AudioBands {
  /** 总能量 0..1 */
  level: number;
  /** 低频（鼓点）0..1 */
  bass: number;
  /** 中频（人声）0..1 */
  mid: number;
  /** 高频 0..1 */
  treble: number;
}

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** 判断音源是否同源（可安全做 Web Audio 分析，不会被 CORS 污染） */
function isSameOriginSrc(src: string): boolean {
  if (!src) return false;
  if (src.startsWith('blob:') || src.startsWith('data:')) return true;
  try {
    const u = new URL(src, window.location.href);
    return u.origin === window.location.origin;
  } catch {
    return false;
  }
}

class Analyzer {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private freq: Uint8Array<ArrayBuffer> | null = null;
  private attachedTo: HTMLAudioElement | null = null;
  private realMode = false;

  /** 合成节拍用的累计时间 / 相位 */
  private synthT = 0;
  private lastBeatAt = 0;
  private beatIndex = 0;

  /**
   * 尝试接管 audio 元素做真实分析。只在同源音源时成功；
   * 跨域或不支持时静默返回 false，由调用方走合成节拍。
   *
   * 注意：createMediaElementSource 一个元素只能调用一次，且一旦接管，
   * 音频就永久经过这条 Web Audio 链路。所以链路建立后绝不主动断开，
   * 只用一个 realMode 开关决定是否读取频谱。切换舞台反复调用 attach
   * 时直接复用已有链路，避免重复创建抛错或把声音断掉。
   */
  attach(): boolean {
    const el = audioController.element();
    if (!el) return false;

    // 已接管过这个元素：直接复用链路，绝不重建 / 重连
    if (this.attachedTo === el && this.source && this.analyser) {
      this.realMode = this.isSameOrigin(el);
      if (this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => {});
      return this.realMode;
    }

    // 已接管的是另一个 audio 元素（理论上不会发生，audio 常驻）：
    // 旧链路不动，只把新元素也接进同一个 analyser
    const src = el.currentSrc || el.src || '';
    if (!isSameOriginSrc(src)) {
      this.realMode = false;
      return false;
    }
    const Ctor = getAudioContextCtor();
    if (!Ctor) return false;

    try {
      if (!this.ctx) {
        this.ctx = new Ctor();
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 512;
        this.analyser.smoothingTimeConstant = 0.75;
        this.freq = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
        this.analyser.connect(this.ctx.destination);
      }
      const analyser = this.analyser;
      const ctx = this.ctx;
      if (!analyser || !ctx) return false;
      const source = ctx.createMediaElementSource(el);
      source.connect(analyser);
      this.source = source;
      this.attachedTo = el;
      this.realMode = true;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      return true;
    } catch {
      // 同源判断失败或已接管过（InvalidStateError）：退回合成节拍，不影响播放
      this.realMode = false;
      return false;
    }
  }

  private isSameOrigin(el: HTMLAudioElement): boolean {
    return isSameOriginSrc(el.currentSrc || el.src || '');
  }

  /** 切换音源时重置合成相位，避免旧曲目节奏延续 */
  reset() {
    this.synthT = 0;
    this.lastBeatAt = 0;
  }

  /**
   * 退出舞台时只关闭频谱读取开关。
   * 绝不 disconnect source / analyser —— 音频永久经过这条链路，断开会导致静音。
   * AudioContext 与节点全部保留，下次进入舞台直接复用。
   */
  detach() {
    this.realMode = false;
  }

  isReal(): boolean {
    return this.realMode;
  }

  /**
   * 读取当前频段。playing 为 false 时返回全 0（画面停住）。
   * dtMs 为距上次调用的时间，用于合成节拍推进。
   */
  sample(playing: boolean, dtMs = 16): AudioBands & { beatIndex: number } {
    if (!playing) {
      return { level: 0, bass: 0, mid: 0, treble: 0, beatIndex: this.beatIndex };
    }

    if (this.realMode && this.analyser && this.freq) {
      try {
        this.analyser.getByteFrequencyData(this.freq);
        const n = this.freq.length;
        const avg = (from: number, to: number) => {
          let sum = 0;
          const a = Math.max(0, Math.min(n - 1, Math.floor(from)));
          const b = Math.max(a, Math.min(n, Math.floor(to)));
          for (let i = a; i < b; i++) sum += this.freq![i];
          return b > a ? sum / (b - a) / 255 : 0;
        };
        // 44.1kHz / fftSize 512 → 每 bin ≈ 86Hz。低频取前几 bin，中频再往上，高频靠后。
        const bass = avg(0, 8);
        const mid = avg(8, 40);
        const treble = avg(40, 110);
        const level = avg(0, 110);
        // 真实模式下的节拍：低频超过阈值且过最小间隔算一次
        const now = performance.now();
        if (bass > 0.55 && now - this.lastBeatAt > 180) {
          this.lastBeatAt = now;
          this.beatIndex++;
        }
        return { level, bass, mid, treble, beatIndex: this.beatIndex };
      } catch {
        // 读取失败则退回合成
        this.realMode = false;
      }
    }

    return this.synthesize(dtMs);
  }

  /** 合成节拍：多频正弦叠加 + 周期性鼓点，视觉上有律动但不跟真实音乐 */
  private synthesize(dtMs: number): AudioBands & { beatIndex: number } {
    const step = Math.min(0.1, Math.max(0, dtMs) / 1000);
    this.synthT += step;
    const t = this.synthT;
    // 约 120 BPM，每 0.5s 一拍
    const bpm = 120;
    const beatPeriod = 60 / bpm;
    const phase = (t % beatPeriod) / beatPeriod;
    const kick = Math.pow(1 - phase, 3); // 每拍开头的冲击衰减
    const bass = Math.min(1, 0.18 + kick * 0.72 + Math.sin(t * 2.3) * 0.08);
    const mid = Math.min(1, 0.24 + (Math.sin(t * 5.1) * 0.5 + 0.5) * 0.5 + kick * 0.2);
    const treble = Math.min(1, 0.2 + (Math.sin(t * 11.7 + 1.3) * 0.5 + 0.5) * 0.55);
    const level = Math.min(1, bass * 0.4 + mid * 0.4 + treble * 0.2);
    const now = performance.now();
    if (phase < step / beatPeriod || now - this.lastBeatAt > beatPeriod * 1000 * 0.9) {
      this.lastBeatAt = now;
      this.beatIndex++;
    }
    return { level, bass, mid, treble, beatIndex: this.beatIndex };
  }
}

export const audioAnalyzer = new Analyzer();
