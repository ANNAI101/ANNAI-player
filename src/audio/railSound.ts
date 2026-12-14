/**
 * 卡片轨道的滑动摩擦音。
 *
 * 全部用 Web Audio 现场合成，不加载任何音频文件：
 * 循环白噪声 → 带通（速度决定明暗）→ 增益（速度决定响度）→ 声像（两条轨道分左右）。
 * 没有声音后自动淡出并 suspend，空闲时不占音频线程。
 */

/** 最大音量：只是 UI 点缀，不能盖过音乐 */
const MAX_GAIN = 0.18;
/** 低于这个速度视作静止 */
const SILENT_SPEED = 28;
/** 到这个速度达到最大音量 */
const LOUD_SPEED = 1600;

interface Rig {
  ctx: AudioContext;
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  panner: StereoPannerNode;
}

let rig: Rig | null = null;
let idleTimer: number | null = null;
let sleeping = false;

function build(): Rig | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  const ctx = new Ctor();
  // 2 秒噪声循环：比短循环更不容易听出周期感
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 700;
  filter.Q.value = 0.6;

  const gain = ctx.createGain();
  gain.gain.value = 0;

  const panner = ctx.createStereoPanner();
  panner.pan.value = 0;

  source.connect(filter).connect(gain).connect(panner).connect(ctx.destination);
  source.start();

  return { ctx, source, filter, gain, panner };
}

/** 必须在用户手势（pointerdown 之类）里首次调用，否则 ctx 会被挂起 */
function wake(): Rig | null {
  if (!rig) rig = build();
  if (!rig) return null;
  if (rig.ctx.state === 'suspended') {
    sleeping = false;
    void rig.ctx.resume();
  }
  return rig;
}

function sleepSoon() {
  if (idleTimer) window.clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => {
    if (!rig || sleeping) return;
    rig.gain.gain.setTargetAtTime(0, rig.ctx.currentTime, 0.12);
    window.setTimeout(() => {
      if (rig && rig.ctx.state === 'running') {
        sleeping = true;
        void rig.ctx.suspend();
      }
    }, 460);
  }, 360);
}

/**
 * 报告一次滑动速度。
 * @param speed 滚动速度 px/s（绝对值）
 * @param pan 声像 −1 全左 … 1 全右
 */
export function railScrub(speed: number, pan: number) {
  const current = wake();
  if (!current) return;
  const now = current.ctx.currentTime;
  const abs = Math.abs(speed);

  if (abs < SILENT_SPEED) {
    // 用较长的时间常数收回，听感是"滑到停下"而不是被掐断
    current.gain.gain.setTargetAtTime(0, now, 0.1);
    sleepSoon();
    return;
  }

  // 0.55 次方：低速也听得见，高速不至于糊成一片
  const amp = Math.pow(Math.min(1, (abs - SILENT_SPEED) / (LOUD_SPEED - SILENT_SPEED)), 0.55);
  current.gain.gain.setTargetAtTime(amp * MAX_GAIN, now, 0.045);
  // 越慢越闷、越快越亮，模拟"摩擦面"随速度变化
  current.filter.frequency.setTargetAtTime(420 + abs * 0.85, now, 0.07);
  current.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.09);
  sleepSoon();
}

/** 在用户手势里提前唤醒，之后 scroll 回调里就能直接改参数 */
export function railWake() {
  if (wake()) sleepSoon();
}

/** 立刻静音（松手、卸载、切页面） */
export function railSilence() {
  if (!rig) return;
  rig.gain.gain.setTargetAtTime(0, rig.ctx.currentTime, 0.08);
  sleepSoon();
}
