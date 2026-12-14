import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { Track } from '../types';
import { LIZI_STAGES } from '../liziStages';
import { useSettingsStore } from '../store/useSettingsStore';
import { CheckIcon, CloseIcon, MusicIcon, SearchIcon, SlidersIcon, SparkIcon } from './Icons';

interface ImmersiveEffectsProps {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  track: Track | null;
}

type PanelTab = 'effects' | 'playback';

/** 从舞台序号派生预览色，只用于轻量卡片，不额外创建 iframe。 */
function previewColors(id: string) {
  const value = Number(id) || 1;
  const hue = (value * 47) % 360;
  return {
    a: `hsl(${hue} 68% 62%)`,
    b: `hsl(${(hue + 58) % 360} 72% 54%)`,
    c: `hsl(${(hue + 182) % 360} 46% 24%)`,
  };
}

export function ImmersiveEffects({ open, onToggle, onClose, track }: ImmersiveEffectsProps) {
  const reduceMotion = useReducedMotion();
  const settings = useSettingsStore();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<PanelTab>('effects');

  const currentStage = LIZI_STAGES.find((stage) => stage.id === settings.liziStageId) ?? LIZI_STAGES[0];
  const preview = previewColors(currentStage.id);
  const filteredStages = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase();
    if (!keyword) return LIZI_STAGES;
    return LIZI_STAGES.filter((stage) =>
      `${stage.id} ${stage.name} ${stage.desc}`.toLocaleLowerCase().includes(keyword),
    );
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const panelMotion = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, x: 30, scale: 0.98 },
        animate: { opacity: 1, x: 0, scale: 1 },
        exit: { opacity: 0, x: 30, scale: 0.98 },
      };

  return (
    <div className="immersive-effects">
      <AnimatePresence>
        {open ? (
          <motion.div
            key="immersive-effects-scrim"
            className="immersive-effects-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={onClose}
            aria-hidden="true"
          />
        ) : null}
      </AnimatePresence>

      <motion.button
        type="button"
        onClick={onToggle}
        aria-label={open ? '关闭歌词动效面板' : '打开歌词动效面板'}
        aria-expanded={open}
        title={open ? '收起动效面板' : '歌词动效'}
        className={`immersive-effects-toggle${open ? ' is-open' : ''}`}
        whileHover={{ scale: 1.05 }}
        whileTap={reduceMotion ? undefined : { scale: 0.95 }}
        transition={{ duration: 150 }}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={open ? 'close' : 'sliders'}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, rotate: -35, scale: 0.7 }}
            animate={{ opacity: 1, rotate: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, rotate: 35, scale: 0.7 }}
            transition={{ duration: 0.18 }}
            className="grid place-items-center"
          >
            {open ? <CloseIcon width={19} height={19} /> : <SlidersIcon width={20} height={20} />}
          </motion.span>
        </AnimatePresence>
      </motion.button>

      <AnimatePresence>
        {open ? (
          <motion.aside
            key="immersive-effects-panel"
            role="dialog"
            aria-modal="true"
            aria-label="全屏歌词动效"
            className="immersive-effects-panel"
            {...panelMotion}
            transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="immersive-effects-head">
              <div>
                <p className="immersive-effects-eyebrow">NOW PLAYING</p>
                <h2>全屏控制</h2>
              </div>
              <div className="immersive-effects-tabs" role="tablist" aria-label="控制面板分类">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'effects'}
                  className={tab === 'effects' ? 'is-active' : ''}
                  onClick={() => setTab('effects')}
                >
                  歌词动效
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'playback'}
                  className={tab === 'playback' ? 'is-active' : ''}
                  onClick={() => setTab('playback')}
                >
                  播放设置
                </button>
              </div>
            </div>

            <div className="immersive-effects-track">
              <div className="immersive-effects-cover">
                {track?.cover ? <img src={track.cover} alt="" draggable={false} /> : <MusicIcon width={18} height={18} />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-semibold text-[#302a23]">{track?.title || '还没有选择歌曲'}</p>
                <p className="mt-0.5 truncate text-[10px] text-[#8a8175]">{track?.artist || '选择一首音乐开始'}</p>
              </div>
              <span className="immersive-effects-live"><i /> LIVE</span>
            </div>

            {tab === 'effects' ? (
              <>
                <div
                  className="immersive-effects-preview"
                  style={{
                    '--preview-a': preview.a,
                    '--preview-b': preview.b,
                    '--preview-c': preview.c,
                  } as CSSProperties}
                >
                  <div className="immersive-effects-preview-orb" />
                  <div className="relative z-10">
                    <span className="immersive-effects-preview-tag"><SparkIcon width={11} height={11} /> 正在演出</span>
                    <p className="mt-3 text-[19px] font-semibold tracking-tight text-white">{currentStage.name}</p>
                    <p className="mt-1 line-clamp-2 max-w-[240px] text-[10px] leading-relaxed text-white/65">
                      {currentStage.desc || '跟随歌词与节拍实时变化的 LIZI 粒子舞台'}
                    </p>
                  </div>
                  <span className="absolute bottom-3 right-3 z-10 text-[9px] tracking-[0.18em] text-white/45">#{currentStage.id}</span>
                </div>

                <label className="immersive-effects-search">
                  <SearchIcon width={15} height={15} />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="搜索动效名称或编号"
                    aria-label="搜索歌词动效"
                  />
                  {query ? (
                    <button type="button" onClick={() => setQuery('')} aria-label="清空搜索">
                      <CloseIcon width={13} height={13} />
                    </button>
                  ) : (
                    <span>{LIZI_STAGES.length}</span>
                  )}
                </label>

                <div className="immersive-effects-section-label">
                  <span>选择动效</span>
                  <span>{filteredStages.length} 个结果</span>
                </div>
                <div className="immersive-effects-grid">
                  {filteredStages.map((stage) => {
                    const active = stage.id === settings.liziStageId;
                    return (
                      <button
                        key={stage.id}
                        type="button"
                        title={stage.desc}
                        aria-pressed={active}
                        onClick={() => settings.set({ liziStageId: stage.id })}
                        className={`immersive-effects-stage${active ? ' is-active' : ''}`}
                      >
                        <span className="immersive-effects-stage-no">{stage.id}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[11px] font-medium">{stage.name}</span>
                          <span className="mt-0.5 block truncate text-[9px] opacity-50">
                            {stage.desc || 'LIZI 动态歌词舞台'}
                          </span>
                        </span>
                        {active ? <CheckIcon width={13} height={13} className="shrink-0" /> : null}
                      </button>
                    );
                  })}
                  {filteredStages.length === 0 ? (
                    <div className="col-span-2 py-10 text-center text-[11px] text-[#9a9185]">没有找到对应动效</div>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="immersive-effects-settings">
                <section>
                  <div className="immersive-effects-section-label"><span>舞台画质</span><span>性能优先</span></div>
                  <div className="immersive-effects-segmented">
                    <button
                      type="button"
                      className={settings.liziQuality === 'full' ? 'is-active' : ''}
                      onClick={() => settings.set({ liziQuality: 'full' })}
                    >
                      <span>高清</span><small>完整粒子与镜头效果</small>
                    </button>
                    <button
                      type="button"
                      className={settings.liziQuality === 'lite' ? 'is-active' : ''}
                      onClick={() => settings.set({ liziQuality: 'lite' })}
                    >
                      <span>轻量</span><small>降分辨率与刷新率</small>
                    </button>
                  </div>
                </section>

                <section>
                  <div className="immersive-effects-section-label"><span>全局动效</span><span>{settings.motion === 'full' ? '完整' : '精简'}</span></div>
                  <div className="immersive-effects-segmented">
                    <button
                      type="button"
                      className={settings.motion === 'full' ? 'is-active' : ''}
                      onClick={() => settings.set({ motion: 'full' })}
                    >
                      <span>流畅</span><small>保留界面过渡动画</small>
                    </button>
                    <button
                      type="button"
                      className={settings.motion === 'lite' ? 'is-active' : ''}
                      onClick={() => settings.set({ motion: 'lite' })}
                    >
                      <span>省电</span><small>减少动画与合成开销</small>
                    </button>
                  </div>
                </section>

                <section>
                  <div className="immersive-effects-section-label">
                    <span>歌词字号</span><span>{Math.round(settings.lyricScale * 100)}%</span>
                  </div>
                  <input
                    className="immersive-effects-range"
                    type="range"
                    min="85"
                    max="135"
                    step="5"
                    value={Math.round(settings.lyricScale * 100)}
                    aria-label="歌词字号"
                    onChange={(event) => settings.set({ lyricScale: Number(event.target.value) / 100 })}
                  />
                  <div className="mt-1 flex justify-between text-[9px] text-[#a0978a]"><span>紧凑</span><span>更大</span></div>
                </section>

                <div className="immersive-effects-tip">
                  <SparkIcon width={15} height={15} />
                  <p>切换舞台会立即重新加载动效。高清模式检测到持续掉帧时会自动降低渲染分辨率；设备发热时建议手动切到「轻量」。</p>
                </div>
              </div>
            )}

            <div className="immersive-effects-foot">
              <span><i /> 切换后立即生效</span>
              <span>LIZI · {LIZI_STAGES.length} STAGES</span>
            </div>
          </motion.aside>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
