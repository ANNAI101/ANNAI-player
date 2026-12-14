import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LyricLine, LyricPreset } from '../types';
import { formatStamp } from '../utils/format';
import { audioController } from '../audio/controller';
import { usePlayerStore } from '../store/usePlayerStore';
import { findActiveLine } from '../parser/lrc';

interface LyricsStageProps {
  lines: LyricLine[];
  /** 上层的当前行（15Hz 进度算的，只作为首帧起点，之后由组件自己按帧校正） */
  activeIndex: number;
  /** 歌词时间偏移：用户微调 + LRC 自带 offset，秒 */
  timeOffset?: number;
  preset: LyricPreset;
  wordByWord: boolean;
  onSeek: (seconds: number) => void;
}

interface RowProps {
  line: LyricLine;
  index: number;
  active: boolean;
  distance: number;
  /** 远处的行才做静态虚化，近处保持锐利，手机上省一层滤镜 */
  far: boolean;
  wordByWord: boolean;
  timeOffset: number;
  onSeek: (seconds: number) => void;
}

const LyricRow = memo(
  function LyricRow({ line, index, active, distance, far, wordByWord, timeOffset, onSeek }: RowProps) {
    // 只有命中行需要逐字状态；这里是一次性读时间（不订阅），避免整行被 15Hz 进度刷新带着重渲染
    const live = active && wordByWord ? usePlayerStore.getState().position + timeOffset : null;
    const chars = active && wordByWord;

    return (
      <button
        type="button"
        data-index={index}
        data-anchor={active ? 'true' : undefined}
        data-far={far ? 'true' : undefined}
        className={`lyric-line ${active ? 'is-active' : ''}`}
        style={{ ['--d' as string]: Math.min(8, distance) }}
        onClick={() => onSeek(line.time)}
        title={formatStamp(line.time)}
        tabIndex={active ? 0 : -1}
      >
        {chars
          ? line.words.map((word, i) => (
              <span
                key={`${word.t}-${i}`}
                data-t={word.t}
                className={`char ${live !== null && live >= word.t ? 'lit' : ''}`}
              >
                {word.text}
              </span>
            ))
          : line.text}
        {line.translation ? <span className="lyric-translation">{line.translation}</span> : null}
      </button>
    );
  },
  (prev, next) =>
    prev.line === next.line &&
    prev.index === next.index &&
    prev.active === next.active &&
    prev.distance === next.distance &&
    prev.far === next.far &&
    prev.wordByWord === next.wordByWord &&
    prev.timeOffset === next.timeOffset,
);

/** 命中行落在可视区的这个比例位置：略高于正中，下方留给接下来的歌词 */
const ANCHOR_RATIO = 0.42;
/** 逐字高亮比声音早一点点上色，抵消 100ms 左右的颜色过渡，看起来才是“当下这一刻” */
const CHAR_LEAD = 0.04;

export function LyricsStage({
  lines,
  activeIndex,
  timeOffset = 0,
  preset,
  wordByWord,
  onSeek,
}: LyricsStageProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const offsetRef = useRef(0);
  const [offset, setOffsetValue] = useState(0);
  const [liveIndex, setLiveIndex] = useState(activeIndex);
  const liveIndexRef = useRef(activeIndex);

  const anchorIndex = liveIndex < 0 ? 0 : liveIndex;

  const setOffset = (value: number) => {
    // 差值极小时不触发重渲染，避免反复微调造成肉眼可见的抖动
    if (Math.abs(offsetRef.current - value) < 0.5) return;
    offsetRef.current = value;
    setOffsetValue(value);
  };

  /**
   * 命中行对到可视区 42% 处，再按上下边界夹一次：
   * 开头不许在顶上留空、结尾不许在底下留空，整块装不满一屏时就整块居中。
   * 全部用 offsetTop 算绝对值（不受 transform 影响），反复校准也不会漂。
   */
  const align = () => {
    const box = boxRef.current;
    if (!box) return;
    const vh = box.clientHeight;
    const rows = Array.from(box.querySelectorAll<HTMLElement>('.lyric-line'));
    if (!vh || !rows.length) {
      setOffset(0);
      return;
    }
    const first = rows[0];
    const last = rows[rows.length - 1];
    const el = box.querySelector<HTMLElement>(`[data-index="${anchorIndex}"]`) ?? first;

    const blockTop = first.offsetTop;
    const blockBottom = last.offsetTop + last.offsetHeight;
    const blockH = blockBottom - blockTop;

    if (blockH <= vh * 0.84) {
      // 歌词不够一屏：整块垂直居中，不硬挤到某一边
      setOffset((vh - blockH) / 2 - blockTop);
      return;
    }
    const anchorY = vh * ANCHOR_RATIO - (el.offsetTop + el.offsetHeight / 2);
    const topLimit = vh * 0.06 - blockTop; // 再往上推，顶上就要露白了
    const bottomLimit = vh * 0.94 - blockBottom; // 再往下拉，底下就要露白了
    setOffset(Math.min(Math.max(anchorY, bottomLimit), topLimit));
  };

  // 命中行固定到可视区上部；还没到第一句时用第一句
  useLayoutEffect(() => {
    align();
    // 字号变化不再走过渡，布局在本次 layoutEffect 里已定型，只留一次兜底校准等字体/封面就位
    const timer = window.setTimeout(align, 260);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveIndex, lines.length, preset]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(() => align());
    observer.observe(box);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorIndex]);

  /**
   * 一个 rAF 循环同时管两件事，都是直接读音频时间：
   * 1) 当前行用逐帧精度判定（不再等 store 的 15Hz 进度，少掉最多 66ms 的“慢半拍”）；
   * 2) 逐字高亮只在该变的瞬间写 class，0 次 React 重渲染。
   */
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    let raf = 0;
    let row: HTMLElement | null = null;
    let spans: HTMLElement[] = [];
    let times: number[] = [];
    let lit = -1;

    const readTime = () => {
      const el = audioController.element();
      const raw = el && Number.isFinite(el.currentTime) ? el.currentTime : usePlayerStore.getState().position;
      return raw + timeOffset;
    };

    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (document.hidden) return;

      const now = readTime();

      // 1) 换行判定：逐帧对齐音频，一次换行只产生一次 React 重渲染
      const idx = findActiveLine(lines, now);
      if (idx !== liveIndexRef.current) {
        liveIndexRef.current = idx;
        setLiveIndex(idx);
      }

      // 2) 逐字高亮
      if (!wordByWord) return;
      const anchor = box.querySelector<HTMLElement>('[data-anchor="true"]');
      if (!anchor) {
        row = null;
        return;
      }
      if (anchor !== row) {
        row = anchor;
        spans = Array.from(anchor.querySelectorAll<HTMLElement>('.char'));
        times = spans.map((span) => Number(span.dataset.t ?? 0));
        lit = -1;
      }
      if (!spans.length) return;

      const played = now + CHAR_LEAD;
      let count = 0;
      while (count < times.length && times[count] <= played) count += 1;
      if (count === lit) return;
      for (let i = 0; i < count; i += 1) spans[i].classList.add('lit');
      for (let i = count; i < spans.length; i += 1) spans[i].classList.remove('lit');
      lit = count;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [lines, timeOffset, wordByWord]);

  return (
    <div className="stage flex min-h-0 flex-1 flex-col" data-preset={preset}>
      <div className="lyric-viewport flex-1" ref={boxRef}>
        <div className="lyric-track" style={{ transform: `translate3d(0, ${offset}px, 0)` }}>
          {lines.map((line, i) => (
            <LyricRow
              key={`${line.time}-${i}`}
              line={line}
              index={i}
              active={i === liveIndex}
              distance={Math.abs(i - (liveIndex < 0 ? 0 : liveIndex))}
              far={Math.abs(i - (liveIndex < 0 ? 0 : liveIndex)) >= 3}
              wordByWord={wordByWord && Math.abs(i - (liveIndex < 0 ? 0 : liveIndex)) <= 2}
              timeOffset={timeOffset}
              onSeek={onSeek}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
