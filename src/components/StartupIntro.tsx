import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';

const INTRO_SEEN_KEY = 'annai.intro.seen.v1';
const BRAND = 'ANNAI'.split('');

type StartupIntroProps = {
  enabled: boolean;
  reducedMotion: boolean;
  replayToken: number;
};

/** 冷启动片头：每个标签页只出现一次，点击或 Escape 都可以跳过。 */
export function StartupIntro({ enabled, reducedMotion, replayToken }: StartupIntroProps) {
  const [phase, setPhase] = useState<'enter' | 'leave' | 'done'>(() => {
    // 开发环境：?nointro 跳过开启动画，方便截图核对界面
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('nointro')) return 'done';
    if (!enabled || reducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 'done';
    try {
      return sessionStorage.getItem(INTRO_SEEN_KEY) ? 'done' : 'enter';
    } catch {
      return 'enter';
    }
  });

  useEffect(() => {
    if (!enabled || reducedMotion) setPhase('done');
  }, [enabled, reducedMotion]);

  useEffect(() => {
    if (!replayToken || reducedMotion) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    try {
      sessionStorage.removeItem(INTRO_SEEN_KEY);
    } catch {
      /* 无法清理也可以直接重播 */
    }
    setPhase('enter');
  }, [replayToken, reducedMotion]);

  useEffect(() => {
    if (phase !== 'enter') return;
    try {
      sessionStorage.setItem(INTRO_SEEN_KEY, '1');
    } catch {
      /* 无痕模式下无法记录也不影响片头播放 */
    }

    const timer = window.setTimeout(() => setPhase('leave'), 2200);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPhase('leave');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [phase]);

  useEffect(() => {
    if (phase !== 'leave') return;
    const timer = window.setTimeout(() => setPhase('done'), 720);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === 'done') return null;

  const dismiss = () => setPhase('leave');

  return (
    <div
      className={`startup-intro ${phase === 'leave' ? 'is-leaving' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="ANNAI 开启动画"
      onClick={dismiss}
    >
      <div className="startup-intro__atmosphere" aria-hidden="true">
        <i className="startup-intro__glow startup-intro__glow--a" />
        <i className="startup-intro__glow startup-intro__glow--b" />
        <i className="startup-intro__grain" />
      </div>

      <header className="startup-intro__top">
        <span>ANNAI · MUSIC EXPERIENCE</span>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            dismiss();
          }}
          aria-label="跳过开启动画"
        >
          跳过 <span aria-hidden="true">↗</span>
        </button>
      </header>

      <div className="startup-intro__content">
        <div className="startup-intro__emblem" aria-hidden="true">
          <span className="startup-intro__orbit" />
          <span className="startup-intro__disc" />
          <span className="startup-intro__center">a</span>
          <i className="startup-intro__satellite" />
        </div>

        <div className="startup-intro__word" aria-label="ANNAI">
          {BRAND.map((letter, index) => (
            <span key={`${letter}-${index}`} style={{ '--letter-index': index } as CSSProperties} aria-hidden="true">
              {letter}
            </span>
          ))}
        </div>
        <p className="startup-intro__tagline">让音乐，慢慢浮现</p>
        <div className="startup-intro__progress" aria-hidden="true"><i /></div>
      </div>

      <footer className="startup-intro__bottom">
        <span>ONLINE LYRICS PLAYER</span>
        <span>LISTEN · FEEL · IMMERSE</span>
      </footer>
    </div>
  );
}
