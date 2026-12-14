import { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

/** 封面在屏幕上的矩形（点击瞬间采集，作为放大/缩回动画的几何锚点） */
export interface CoverRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 动画方向：in = 从封面放大到全屏；out = 从全屏缩回封面 */
export type ZoomPhase = 'in' | 'out';

interface CoverZoomProps {
  cover: string | undefined;
  /** 封面矩形；进入时来自点击采集，退出时复用同一矩形作为缩回目标 */
  from: CoverRect | null;
  /** null 表示当前无动画，组件不渲染任何内容 */
  phase: ZoomPhase | null;
  /** 放大到约六成时通知外层把歌词舞台淡入，和封面淡出交叉，避免中途露出底层页面 */
  onReveal?: () => void;
  onDone: (phase: ZoomPhase) => void;
}

const IN_DURATION = 0.62;
const OUT_DURATION = 0.66;
/** 舞台开始淡入的时间点（秒） */
const REVEAL_AT = IN_DURATION * 0.58;

/**
 * 点击播放条小封面 → 全屏歌词之间的「共享元素」双向过渡。
 *
 * 关键点（修复放大/缩回时的画面撕裂）：
 * - 只对 `transform`（位移 + 缩放）和 `opacity` 做插值，全部由合成器直接处理，
 *   不再逐帧改动 left/top/width/height，避免每帧整页重排 + 图片重采样。
 * - 缩放层始终按视口尺寸栅格化，用 scale 缩到封面大小，放大过程只做纹理采样，不重绘。
 * - 去掉逐帧变化的 blur() 滤镜（全屏层每帧重算高斯模糊是最主要的掉帧来源）。
 * - 圆角不再逐帧插值（缩放会拉伸圆角），改用固定的极小圆角，肉眼不可见。
 */
export function CoverZoom({ cover, from, phase, onReveal, onDone }: CoverZoomProps) {
  const reduceMotion = useReducedMotion();
  const vw = typeof window !== 'undefined' ? window.innerWidth : 0;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 0;

  const revealRef = useRef(onReveal);
  revealRef.current = onReveal;

  // 系统开启「减少动态效果」时不播动画，立即通知完成
  useEffect(() => {
    if (reduceMotion && from && phase) onDone(phase);
  }, [reduceMotion, from, phase, onDone]);

  // 放大过半时提前把舞台淡入，和封面的淡出重叠成一次交叉过渡
  useEffect(() => {
    if (phase !== 'in' || !from || reduceMotion) return;
    const timer = window.setTimeout(() => revealRef.current?.(), REVEAL_AT * 1000);
    return () => window.clearTimeout(timer);
  }, [phase, from, reduceMotion]);

  if (!phase || !from || !cover || reduceMotion) return null;
  if (vw <= 0 || vh <= 0) return null;

  const isIn = phase === 'in';
  const sx = Math.max(from.width, 1) / vw;
  const sy = Math.max(from.height, 1) / vh;

  // 位移与缩放：放大时 封面矩形 → 铺满视口；缩回时反向，末段留一点停顿等封面层就位
  const move = isIn
    ? {
        x: [from.x, 0],
        y: [from.y, 0],
        scaleX: [sx, 1],
        scaleY: [sy, 1],
      }
    : {
        x: [0, 0, from.x],
        y: [0, 0, from.y],
        scaleX: [1, 1, sx],
        scaleY: [1, 1, sy],
      };

  const moveTransition = isIn
    ? { duration: IN_DURATION, ease: [0.22, 1, 0.36, 1] as [number, number, number, number] }
    : {
        duration: OUT_DURATION,
        times: [0, 0.14, 1],
        ease: [0.32, 0, 0.24, 1] as [number, number, number, number],
      };

  // 封面只做透明度淡出，交给合成器，代价极低
  const opacity = isIn ? [1, 1, 0] : [1, 1, 0];
  const opacityTransition = isIn
    ? { duration: IN_DURATION, times: [0, 0.66, 1], ease: 'linear' as const }
    : { duration: OUT_DURATION, times: [0, 0.62, 1], ease: 'linear' as const };

  // 首帧必须落在起始几何位置，否则第一帧会闪一下全屏
  const start = isIn
    ? { x: from.x, y: from.y, scaleX: sx, scaleY: sy, opacity: 1 }
    : { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 };

  return (
    <div
      className="pointer-events-none fixed inset-0 overflow-hidden"
      style={{ zIndex: 90, contain: 'strict', isolation: 'isolate' }}
      aria-hidden="true"
    >
      <motion.div
        className="absolute left-0 top-0 origin-top-left"
        style={{
          width: vw,
          height: vh,
          willChange: 'transform, opacity',
          backfaceVisibility: 'hidden',
        }}
        initial={start}
        animate={{ ...move, opacity }}
        transition={{
          x: moveTransition,
          y: moveTransition,
          scaleX: moveTransition,
          scaleY: moveTransition,
          opacity: opacityTransition,
        }}
        onAnimationComplete={() => onDone(phase)}
      >
        <img
          src={cover}
          alt=""
          className="h-full w-full select-none object-cover"
          draggable={false}
          decoding="async"
        />
      </motion.div>
    </div>
  );
}

export default CoverZoom;
