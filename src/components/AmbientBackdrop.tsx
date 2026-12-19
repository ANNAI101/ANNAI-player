import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Palette } from '../types';

interface AmbientBackdropProps {
  cover?: string;
  palette: Palette;
  playing?: boolean;
  /** immersive：沉浸模式，壁纸更浓一点，把封面推到前面 */
  variant?: 'stage' | 'immersive';
  /** 0.25–1：壁纸整体强度 */
  strength?: number;
  /** 封面底色模糊半径（px），0 会露出清楚的原图 */
  blur?: number;
  /** 光斑漂移速度 */
  drift?: 'off' | 'slow' | 'normal';
  /** 是否显示漂浮光点 */
  sparkles?: boolean;
  /** 0–1：壁纸上再盖一层主题底色雾气，让整套配色压过封面本身的颜色 */
  tint?: number;
}

/**
 * 跟着专辑封面走的动态壁纸：
 * - 封面上糊一层大面积高斯模糊作为底色，换歌时交叉淡入
 * - 三个缓慢漂移的光斑取封面主色，播放时呼吸更明显
 * - 最上面压一层浅色纱，保证文字始终可读
 */
export function AmbientBackdrop({
  cover,
  palette,
  playing = false,
  variant = 'stage',
  strength = 1,
  blur = 58,
  drift = 'normal',
  sparkles = true,
  tint = 0,
}: AmbientBackdropProps) {
  const [layers, setLayers] = useState<{ key: string; cover: string }[]>(() =>
    cover ? [{ key: 'init', cover }] : [],
  );
  const seq = useRef(0);

  useEffect(() => {
    if (!cover) return;
    setLayers((prev) => {
      if (prev.length && prev[prev.length - 1].cover === cover) return prev;
      seq.current += 1;
      return [...prev.slice(-1), { key: `${seq.current}-${cover.slice(-24)}`, cover }];
    });
  }, [cover]);

  const style = {
    '--bd-accent': palette.accent,
    '--bd-mid': palette.mid,
    '--bd-deep': palette.deep,
    '--bd-blur': `${blur}px`,
    '--bd-speed': drift === 'slow' ? 2.2 : 1,
  } as CSSProperties;

  return (
    <div
      className={`ambient${playing ? ' is-playing' : ''}${variant === 'immersive' ? ' ambient--immersive' : ''}${
        drift === 'off' ? ' ambient--still' : ''
      }${cover ? '' : ' ambient--empty'}`}
      style={{ ...style, opacity: strength }}
      aria-hidden="true"
    >
      <div className="ambient__covers">
        {layers.map((layer, i) => (
          <div
            key={layer.key}
            className={`ambient__cover${i === layers.length - 1 && layers.length > 1 ? ' ambient__cover--in' : ''}`}
            style={{ backgroundImage: `url(${layer.cover})` }}
          />
        ))}
        {!layers.length ? <div className="ambient__cover ambient__cover--empty" /> : null}
      </div>

      <div className="ambient__aurora">
        <span className="ambient__blob ambient__blob--a" />
        <span className="ambient__blob ambient__blob--b" />
        <span className="ambient__blob ambient__blob--c" />
      </div>

      <div className="ambient__sparkles" style={{ display: sparkles ? undefined : 'none' }}>
        {Array.from({ length: 8 }).map((_, i) => (
          <span
            key={i}
            className="ambient__spark"
            style={
              {
                '--i': i,
                left: `${6 + i * 11.6}%`,
                top: `${12 + (i % 4) * 21}%`,
              } as CSSProperties
            }
          />
        ))}
      </div>

      <div className="ambient__scrim" />
      {tint > 0 ? <div className="ambient__tint" style={{ opacity: tint }} /> : null}
      <div className="ambient__grain" />
    </div>
  );
}