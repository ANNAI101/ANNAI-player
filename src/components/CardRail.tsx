import {
  Children,
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { ChevronIcon } from './Icons';
import { railScrub, railSilence, railWake } from '../audio/railSound';
import { usePlayerStore } from '../store/usePlayerStore';

/** 摩擦音的声像位置：上轨道偏左、下轨道偏右，滑起来能听出"两条轨道" */
const PAN = { left: -0.62, right: 0.62, center: 0 } as const;

interface CardRailProps {
  title: string;
  /** 标题右侧的附加操作（换一批 / 播放全部之类） */
  action?: ReactNode;
  /** 每个卡片必须自己带固定宽度（如 w-[164px]），轨道只负责横向排列 */
  children: ReactNode;
  className?: string;
  /** 滑动摩擦音落在哪一侧 */
  soundSide?: 'left' | 'right' | 'center';
}

/**
 * 横向卡片轨道：鼠标拖拽 + 触屏滑动 + 两侧翻页按钮 + 吸附对齐 + 摩擦音。
 *
 * - 触屏交给浏览器原生惯性滚动，不拦截；只有鼠标才做拖拽。
 * - 鼠标拖拽松手后自己跑一段惯性，速度衰减到阈值再交给 scroll-snap 吸附。
 * - 拖拽过程中临时关掉 scroll-snap，否则浏览器会把位置吸回去，手感一顿一顿。
 * - 拖拽结束时吞掉紧随其后的 click，避免"想滑动却点开了歌单"。
 * - 摩擦音由 scroll 速度驱动，拖动、惯性、箭头翻页、触屏滑动都会发声，停下自动淡出。
 */
export function CardRail({
  title,
  action,
  children,
  className = '',
  soundSide = 'center',
}: CardRailProps) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const drag = useRef({
    down: false,
    startX: 0,
    startY: 0,
    startLeft: 0,
    moved: false,
    /** 最近若干次指针采样的位置/时间，用来算一个稳定的松手速度 */
    history: [] as Array<{ t: number; l: number }>,
    /** 是否是触摸操作 */
    isTouch: false,
  });
  /** 惯性滚动的 rAF */
  const glide = useRef(0);
  /** scroll 事件静默检测：停手后把音效收回 */
  const silenceTimer = useRef(0);
  const lastScroll = useRef({ left: 0, time: 0 });
  const speed = useRef(0);
  const pan = PAN[soundSide];

  const emit = useCallback(
    (px: number) => {
      // 静音时完全不出声，避免和"静音"按钮的预期打架
      railScrub(usePlayerStore.getState().muted ? 0 : px, pan);
    },
    [pan],
  );

  const sync = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    // 12px 容差：内边距和吸附会让初始 scrollLeft 是 4px 左右，不然左箭头一进来就是亮的
    setEdge({ left: el.scrollLeft > 12, right: el.scrollLeft < max - 12 });
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [sync, children]);

  useEffect(
    () => () => {
      cancelAnimationFrame(glide.current);
      window.clearTimeout(silenceTimer.current);
      railSilence();
    },
    [],
  );

  /** 滚动事件是唯一的速度来源：鼠标、惯性、箭头、触屏都走这里 */
  const handleScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const now = performance.now();
    const prev = lastScroll.current;
    const dt = now - prev.time;
    const dx = el.scrollLeft - prev.left;
    lastScroll.current = { left: el.scrollLeft, time: now };

    if (dt > 0 && dt < 180 && prev.time > 0) {
      const instant = Math.abs(dx / dt) * 1000;
      // 轻度平滑，免得单帧抖动让声音一抽一抽
      speed.current = speed.current * 0.6 + instant * 0.4;
      emit(speed.current);
    }

    sync();

    window.clearTimeout(silenceTimer.current);
    silenceTimer.current = window.setTimeout(() => {
      speed.current = 0;
      emit(0);
    }, 90);
  };

  const stopGlide = () => {
    if (!glide.current) return;
    cancelAnimationFrame(glide.current);
    glide.current = 0;
    scroller.current?.classList.remove('is-dragging');
  };

  const finishGlide = (el: HTMLDivElement) => {
    glide.current = 0;
    el.classList.remove('is-dragging');
    sync();
  };

  /** 松手后的惯性：速度按指数衰减，撞到边界或慢到阈值就交给吸附 */
  const startGlide = (el: HTMLDivElement, initial: number) => {
    let vel = Math.max(-3000, Math.min(3000, initial));
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(48, now - last) / 1000;
      last = now;
      // 指数衰减：约 1 秒内走完大半行程，手感是"滑一下就停"
      vel *= Math.pow(0.012, dt);
      const before = el.scrollLeft;
      el.scrollLeft = before + vel * dt;
      // 到两头了：浏览器会夹住位置，再跑也没意义
      if (el.scrollLeft === before && Math.abs(vel) > 200) {
        finishGlide(el);
        return;
      }
      if (Math.abs(vel) < 60) {
        finishGlide(el);
        return;
      }
      glide.current = requestAnimationFrame(step);
    };
    glide.current = requestAnimationFrame(step);
  };

  const page = (dir: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    stopGlide();
    el.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.82), behavior: 'smooth' });
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    // 音频上下文必须在手势里创建/恢复，scroll 回调里再做就晚了
    railWake();
    const isTouch = event.pointerType === 'touch';
    const el = scroller.current;
    if (!el) return;
    stopGlide();

    // 触屏交给浏览器原生惯性滚动（原生吸附+惯性最顺滑），
    // 只让鼠标走 JS 拖拽；scroll 事件仍会驱动摩擦音，所以触屏滑动照样有声。
    if (isTouch) return;

    const now = performance.now();
    drag.current = {
      down: true,
      startX: event.clientX,
      startY: event.clientY,
      startLeft: el.scrollLeft,
      moved: false,
      history: [{ t: now, l: el.scrollLeft }],
      isTouch: false,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = scroller.current;
    if (!el || !drag.current.down) return;
    const dx = event.clientX - drag.current.startX;
    const dy = event.clientY - drag.current.startY;

    // 触摸操作：检查是否是垂直滚动（页面滚动），如果是则不拦截
    if (drag.current.isTouch) {
      if (!drag.current.moved && Math.abs(dy) > Math.abs(dx)) {
        // 垂直滚动，放弃拖拽，让浏览器处理页面滚动
        drag.current.down = false;
        return;
      }
    }

    if (!drag.current.moved) {
      if (Math.abs(dx) < 5) return;
      drag.current.moved = true;
      el.classList.add('is-dragging');
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
        /* 已释放 */
      }
    }
    el.scrollLeft = drag.current.startLeft - dx;

    // 采样窗口约 8 帧：松手时用首尾位移算速度，比单帧稳得多
    const history = drag.current.history;
    history.push({ t: performance.now(), l: el.scrollLeft });
    if (history.length > 8) history.shift();
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = scroller.current;
    if (!el || !drag.current.down) return;
    drag.current.down = false;
    try {
      if (!drag.current.isTouch) {
        el.releasePointerCapture(event.pointerId);
      }
    } catch {
      /* 没拿到捕获 */
    }

    const history = drag.current.history;
    let v = 0;
    if (history.length > 1) {
      const first = history[0];
      const last = history[history.length - 1];
      const dt = last.t - first.t;
      if (dt > 8) v = ((last.l - first.l) / dt) * 1000;
    }
    const moved = drag.current.moved;
    drag.current.history = [];

    if (moved && Math.abs(v) > 120) {
      // 惯性期间留着 is-dragging，免得上滑途中被 scroll-snap 拽回去
      startGlide(el, v);
      return;
    }
    el.classList.remove('is-dragging');
    sync();
  };

  return (
    <section className={className}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[11px] font-medium text-ink-soft">{title}</p>
        <div className="flex shrink-0 items-center gap-1.5">
          {action}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => page(-1)}
              disabled={!edge.left}
              aria-label={`${title}：往前翻`}
              className="card-rail-arrow"
            >
              <ChevronIcon width={13} height={13} className="rotate-180" />
            </button>
            <button
              type="button"
              onClick={() => page(1)}
              disabled={!edge.right}
              aria-label={`${title}：往后翻`}
              className="card-rail-arrow"
            >
              <ChevronIcon width={13} height={13} />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scroller}
        onScroll={handleScroll}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(event) => {
          if (!drag.current.moved) return;
          drag.current.moved = false;
          event.preventDefault();
          event.stopPropagation();
        }}
        className="card-rail -mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1.5"
      >
        {Children.map(children, (child, index) =>
          child ? (
            <div key={index} className="shrink-0">
              {child}
            </div>
          ) : null,
        )}
      </div>
    </section>
  );
}

export default CardRail;
