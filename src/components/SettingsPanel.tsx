import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { LyricPreset } from '../types';
import { LIZI_STAGES } from '../liziStages';
import { useAccountStore } from '../store/useAccountStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { useNeteaseStore } from '../store/useNeteaseStore';
import { usePlayerStore } from '../store/usePlayerStore';
import {
  KEY_LABELS,
  comboOf,
  prettyKey,
  useSettingsStore,
  type KeyAction,
} from '../store/useSettingsStore';
import {
  CheckIcon,
  ClockIcon,
  CloseIcon,
  DiscIcon,
  ExternalIcon,
  FolderIcon,
  HeartIcon,
  LibraryIcon,
  LinkIcon,
  MusicIcon,
  PlugIcon,
  QueueIcon,
  SearchIcon,
  SettingsIcon,
  SparkIcon,
  TextIcon,
  UserIcon,
} from './Icons';
import { THEME_PRESETS, previewGradient } from '../services/themes';
import { applyFullscreenStyle, isDesktopShell, toggleDesktopFullscreen } from '../services/desktopShell';

interface SettingsPanelProps {
  open: boolean;
  onClose: () => void;
  onOpenConnect: () => void;
  onReplayIntro: () => void;
}

type SectionId =
  | 'theme'
  | 'appearance'
  | 'stage'
  | 'home'
  | 'control'
  | 'lyrics'
  | 'general'
  | 'keys'
  | 'connect'
  | 'storage'
  | 'desktop'
  | 'perf'
  | 'modules'
  | 'dev'
  | 'help';

const GROUPS: Array<{ label: string; items: Array<{ id: SectionId; name: string; icon: ReactNode }> }> = [
  {
    label: '界面',
    items: [
      { id: 'theme', name: '主题', icon: <SparkIcon width={14} height={14} /> },
      { id: 'appearance', name: '外观', icon: <DiscIcon width={14} height={14} /> },
      { id: 'stage', name: '播放页', icon: <MusicIcon width={14} height={14} /> },
      { id: 'home', name: '主页与歌单', icon: <LibraryIcon width={14} height={14} /> },
    ],
  },
  {
    label: '音乐',
    items: [
      { id: 'control', name: '播放控制', icon: <QueueIcon width={14} height={14} /> },
      { id: 'lyrics', name: '歌词', icon: <TextIcon width={14} height={14} /> },
    ],
  },
  {
    label: '应用',
    items: [
      { id: 'general', name: '通用', icon: <SettingsIcon width={14} height={14} /> },
      { id: 'keys', name: '快捷操作', icon: <SparkIcon width={14} height={14} /> },
    ],
  },
  {
    label: '',
    items: [
      { id: 'connect', name: '连接与集成', icon: <PlugIcon width={14} height={14} /> },
      { id: 'storage', name: '存储与备份', icon: <FolderIcon width={14} height={14} /> },
      { id: 'desktop', name: '桌面', icon: <HeartIcon width={14} height={14} /> },
      { id: 'perf', name: '性能与动效', icon: <SparkIcon width={14} height={14} /> },
    ],
  },
  {
    label: '高级',
    items: [
      { id: 'modules', name: '模块', icon: <FolderIcon width={14} height={14} /> },
      { id: 'dev', name: '开发者', icon: <UserIcon width={14} height={14} /> },
    ],
  },
];

/** 侧栏自上而下的顺序，用来判断切页方向 */
const ORDER: SectionId[] = [...GROUPS.flatMap((group) => group.items.map((item) => item.id)), 'help'];

const PRESETS: Array<{ id: LyricPreset; name: string; desc: string }> = [
  { id: 'lizi', name: 'LIZI 粒子舞台', desc: '68 种粒子 / 3D 演出，随节拍律动' },
];

const SWATCHES = ['#c8553d', '#d9a441', '#4f8a5b', '#3f7cac', '#7a5ea8', '#c2497f', '#5f7a8a', '#2f2b26'];

export function SettingsPanel({ open, onClose, onOpenConnect, onReplayIntro }: SettingsPanelProps) {
  const reduceMotion = useReducedMotion();
  const [section, setSection] = useState<SectionId>('appearance');
  const [query, setQuery] = useState('');
  /** 内容切换方向：往下切从右进，往回切从左进 */
  const [slideDir, setSlideDir] = useState<1 | -1>(1);

  const s = useSettingsStore();

  /* ---- 左侧导航的白色滑块：量一下当前项的位置，让滑块滑过去而不是跳 ---- */
  const navRef = useRef<HTMLDivElement | null>(null);
  const navItems = useRef(new Map<SectionId, HTMLButtonElement>());
  const [pill, setPill] = useState<{ top: number; height: number } | null>(null);

  const measurePill = useCallback(() => {
    const container = navRef.current;
    const el = navItems.current.get(section);
    if (!container || !el) {
      setPill(null);
      return;
    }
    const box = container.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    setPill({ top: rect.top - box.top + container.scrollTop, height: rect.height });
  }, [section]);

  useLayoutEffect(() => {
    if (!open) return;
    measurePill();
    const raf = requestAnimationFrame(measurePill);
    return () => cancelAnimationFrame(raf);
  }, [open, measurePill, query]);

  useEffect(() => {
    const onResize = () => measurePill();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [measurePill]);

  const goSection = (id: SectionId) => {
    if (id === section) return;
    const order = ORDER.indexOf(id);
    const prev = ORDER.indexOf(section);
    setSlideDir(order >= prev ? 1 : -1);
    setSection(id);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !capturingRef.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  /* ---- 快捷键录制 ---- */
  const [capturing, setCapturing] = useState<KeyAction | null>(null);
  const capturingRef = useRef<KeyAction | null>(null);
  capturingRef.current = capturing;

  useEffect(() => {
    if (!capturing) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.code === 'Escape') {
        setCapturing(null);
        return;
      }
      if (['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight'].includes(event.code)) {
        return;
      }
      s.setKey(capturing, comboOf(event));
      setCapturing(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capturing, s]);

  const filtered = GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => item.name.includes(query.trim())),
  })).filter((group) => group.items.length);

  const title = sectionTitle(section);

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="fixed inset-0 z-[72] grid place-items-center px-1.5 py-2 sm:px-4 sm:py-3"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <div className="absolute inset-0 bg-black/35" onClick={onClose} aria-hidden="true" />

          <motion.section
            role="dialog"
            aria-label="设置"
            className="settings-shell relative z-10 flex h-[min(94dvh,780px)] w-[min(97vw,1000px)] flex-col overflow-hidden sm:h-[min(90vh,780px)] sm:flex-row"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 12 }}
            transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          >
        {/* 左侧分组（手机端变成顶部横向胶囊） */}
        <aside className="flex w-full shrink-0 flex-col border-b border-black/[0.06] bg-gradient-to-b from-[#f2ede4] to-[#eae3d8] sm:w-[208px] sm:border-b-0 sm:border-r">
          <div className="px-3 pt-3">
            <div className="flex items-center gap-1.5 rounded-full border border-black/[0.05] bg-white/70 px-2.5 py-1.5 transition focus-within:border-black/[0.12] focus-within:bg-white">
              <SearchIcon width={12} height={12} className="shrink-0 text-ink-faint" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索设置"
                spellCheck={false}
                aria-label="搜索设置"
                className="min-w-0 flex-1 bg-transparent text-[11.5px] text-ink outline-none placeholder:text-ink-faint"
              />
            </div>
          </div>

          <div className="thin-scroll flex gap-1.5 overflow-x-auto px-3 py-2.5 sm:hidden">
            {GROUPS.flatMap((group) => group.items)
              .concat([{ id: 'help' as SectionId, name: '帮助', icon: <ClockIcon width={12} height={12} /> }])
              .filter((item) => item.name.includes(query.trim()))
              .map((item) => {
                const active = item.id === section;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => goSection(item.id)}
                    style={active ? { backgroundColor: '#ffffff' } : undefined}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] transition-colors duration-200 ${
                      active
                        ? 'font-medium text-ink shadow-[0_10px_24px_-22px_rgba(0,0,0,0.7)]'
                        : 'text-ink-soft'
                    }`}
                  >
                    <span className={active ? 'text-[var(--accent-ink)]' : 'text-ink-faint'}>{item.icon}</span>
                    {item.name}
                  </button>
                );
              })}
          </div>

          <div ref={navRef} className="thin-scroll relative mt-2 hidden min-h-0 flex-1 overflow-y-auto px-2 pb-3 sm:block">
            {/* 滑块：跟着当前分组滑过去，而不是原地白块跳 */}
            <span
              aria-hidden
              className="pointer-events-none absolute left-2 right-2 z-0 rounded-xl bg-white shadow-[0_14px_28px_-24px_rgba(30,24,16,0.85),0_0_0_1px_rgba(255,255,255,0.9)] transition-[transform,height,opacity] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
              style={{
                top: 0,
                height: pill?.height ?? 0,
                opacity: pill && section !== 'help' ? 1 : 0,
                transform: `translateY(${pill?.top ?? 0}px)`,
              }}
            />
            {filtered.length ? (
              filtered.map((group, gi) => (
                <div key={gi} className="relative z-[1] mb-1.5">
                  {group.label ? (
                    <p className="px-2 pb-1 pt-2 text-[9.5px] font-medium tracking-[0.22em] text-ink-faint">
                      {group.label}
                    </p>
                  ) : null}
                  {group.items.map((item) => {
                    const active = item.id === section;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        ref={(el) => {
                          if (el) navItems.current.set(item.id, el);
                          else navItems.current.delete(item.id);
                        }}
                        onClick={() => goSection(item.id)}
                        className={`mb-0.5 flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] transition-colors duration-200 ${
                          active
                            ? 'font-medium text-ink'
                            : 'text-ink-soft hover:bg-white/55 hover:text-ink'
                        }`}
                      >
                        <span className={active ? 'text-[var(--accent-ink)]' : 'text-ink-faint'}>
                          {item.icon}
                        </span>
                        {item.name}
                      </button>
                    );
                  })}
                </div>
              ))
            ) : (
              <p className="px-2 py-6 text-center text-[11px] text-ink-faint">没有匹配的设置</p>
            )}
          </div>

          <div className="mx-2 mt-1 hidden h-px bg-black/[0.07] sm:block" />
          <button
            type="button"
            onClick={() => goSection('help')}
            style={section === 'help' ? { backgroundColor: '#ffffff' } : undefined}
            className={`mx-2 mb-2 mt-1.5 hidden items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] transition-colors duration-200 sm:flex ${
              section === 'help' ? 'font-medium text-ink' : 'text-ink-soft hover:bg-white/55'
            }`}
          >
            <span className="text-ink-faint">
              <ClockIcon width={14} height={14} />
            </span>
            帮助
          </button>
        </aside>

        {/* 右侧内容 */}
        <div className="flex min-w-0 flex-1 flex-col bg-[#f7f4ee]">
          <header className="relative flex items-center justify-between border-b border-black/[0.05] bg-white/25 px-3.5 py-2.5 sm:px-6 sm:py-3.5">
            <div className="flex min-w-0 items-baseline gap-2">
              <h2 className="truncate text-[17px] font-semibold tracking-tight text-ink">{title}</h2>
              <span className="hidden text-[10px] tracking-[0.18em] text-ink-faint sm:inline">SETTINGS</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭设置"
              className="grid h-8 w-8 place-items-center rounded-full border border-black/[0.06] bg-white/70 text-ink-faint transition hover:bg-white hover:text-ink"
            >
              <CloseIcon width={15} height={15} />
            </button>
          </header>

          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-3.5 py-4 sm:px-6 sm:py-5">
            <div key={section} className={slideDir > 0 ? 'settings-slide-fwd' : 'settings-slide-back'}>
              {section === 'theme' ? <ThemePage /> : null}
              {section === 'appearance' ? <Appearance /> : null}
              {section === 'stage' ? <StagePage /> : null}
              {section === 'home' ? <HomePage /> : null}
              {section === 'control' ? <Control /> : null}
              {section === 'lyrics' ? <Lyrics /> : null}
              {section === 'general' ? <General onReplayIntro={onReplayIntro} /> : null}
              {section === 'keys' ? (
                <Keys capturing={capturing} onCapture={setCapturing} />
              ) : null}
              {section === 'connect' ? <Connect onOpenConnect={onOpenConnect} /> : null}
              {section === 'storage' ? <Storage /> : null}
              {section === 'desktop' ? <Desktop /> : null}
              {section === 'perf' ? <Perf /> : null}
              {section === 'modules' ? <Modules /> : null}
              {section === 'dev' ? <Dev /> : null}
              {section === 'help' ? <Help /> : null}
            </div>
          </div>
        </div>
          </motion.section>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function sectionTitle(id: SectionId) {
  const map: Record<SectionId, string> = {
    theme: '主题',
    appearance: '外观',
    stage: '播放页',
    home: '主页与歌单',
    control: '播放控制',
    lyrics: '歌词',
    general: '通用',
    keys: '快捷操作',
    connect: '连接与集成',
    storage: '存储与备份',
    desktop: '桌面',
    perf: '性能与动效',
    modules: '模块',
    dev: '开发者',
    help: '帮助',
  };
  return map[id];
}

/* ---------------- 通用控件 ---------------- */

function Card({ title, hint, children }: { title?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="mb-3.5">
      {title ? (
        <p className="mb-1.5 px-1 text-[11px] font-medium tracking-[0.06em] text-ink-faint">
          {title}
          {hint ? <span className="ml-1.5 font-normal opacity-70">{hint}</span> : null}
        </p>
      ) : null}
      <div className="settings-card overflow-hidden">{children}</div>
    </div>
  );
}

function Row({
  title,
  desc,
  children,
  last,
}: {
  title: string;
  desc?: string;
  children: ReactNode;
  last?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 sm:gap-4 sm:px-4 sm:py-3 ${
        last ? '' : 'border-b border-black/[0.045]'
      }`}
    >
      <div className="min-w-0">
        <p className="text-[12.5px] text-ink">{title}</p>
        {desc ? <p className="mt-0.5 text-[10.5px] leading-relaxed text-ink-faint">{desc}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 rounded-full border transition ${
        checked ? 'border-transparent bg-[var(--accent)]' : 'border-black/10 bg-black/[0.08]'
      }`}
    >
      <span
        className="absolute top-1/2 h-[18px] w-[18px] -translate-y-1/2 rounded-full bg-white shadow-sm transition-all"
        style={{ left: checked ? 22 : 3 }}
      />
    </button>
  );
}

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex rounded-full bg-black/[0.05] p-0.5">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            onClick={() => onChange(option.value)}
            className={`rounded-full px-2.5 py-1 text-[11px] transition ${
              active ? 'bg-white font-medium text-ink shadow-sm' : 'text-ink-faint hover:text-ink'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function Slider({
  value,
  min,
  max,
  step,
  onChange,
  label,
  format,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  label: string;
  format?: (value: number) => string;
}) {
  return (
    <div className="flex w-[148px] items-center gap-2 sm:w-[190px]">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(event) => onChange(Number(event.target.value))}
        className="min-w-0 flex-1 accent-[var(--accent)]"
      />
      <span className="numeric w-9 shrink-0 text-right text-[10.5px] text-ink-faint">
        {format ? format(value) : value}
      </span>
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="mb-3 rounded-xl border border-black/[0.06] bg-black/[0.025] px-3 py-2.5 text-[10.5px] leading-relaxed text-ink-faint">
      {children}
    </p>
  );
}

/* ---------------- 各分区 ---------------- */

/** 取色器：一颗色块 + 一个原生取色器，点色块直接调色 */
function ColorPick({
  value,
  onChange,
  label,
  size = 'h-5 w-5',
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  size?: string;
}) {
  return (
    <label
      className={`relative grid ${size} cursor-pointer place-items-center rounded-full ring-1 ring-black/15 transition hover:scale-110`}
      style={{ background: value }}
      title={label}
    >
      <input
        type="color"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        className="sr-only"
      />
    </label>
  );
}

function ThemePage() {
  const s = useSettingsStore();
  const [draftName, setDraftName] = useState('');
  const accentOf = (mode: 'cover' | 'custom', color: string) => (mode === 'custom' ? color : '#c8553d');

  return (
    <>
      <Card title="预设主题" hint={`当前：${s.themeName}`}>
        <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3">
          {THEME_PRESETS.map((item) => {
            const active = s.themeId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => s.useTheme(item.id)}
                aria-pressed={active}
                className={`rounded-2xl border p-2 text-left transition ${
                  active
                    ? 'border-[var(--accent)]/45 bg-white/75 shadow-[0_10px_24px_-18px_rgba(30,24,16,0.6)]'
                    : 'border-black/[0.06] bg-white/45 hover:bg-white/70'
                }`}
              >
                <span
                  className="block h-9 w-full rounded-xl ring-1 ring-black/[0.04]"
                  style={{
                    background: previewGradient(
                      item.seeds,
                      accentOf(item.look.accentMode, item.look.accentColor),
                    ),
                  }}
                />
                <span className="mt-1.5 flex items-center gap-1">
                  <span className="text-[11.5px] font-medium text-ink">{item.name}</span>
                  {active ? <CheckIcon width={11} height={11} className="text-[var(--accent)]" /> : null}
                </span>
                <span className="mt-0.5 block text-[9.5px] leading-snug text-ink-faint">{item.hint}</span>
              </button>
            );
          })}
        </div>
      </Card>

      <Card title="微调当前主题" hint={s.themeName}>
        <Row title="背景底色" desc="壁纸透出来的那层底，整页都受它影响">
          <ColorPick
            value={s.themeSeeds.veil}
            onChange={(value) => s.setThemeSeeds({ veil: value })}
            label="背景底色"
          />
        </Row>
        <Row title="文字色" desc="次级文字与弱提示会按比例自动调淡，不用逐个改">
          <ColorPick
            value={s.themeSeeds.ink}
            onChange={(value) => s.setThemeSeeds({ ink: value })}
            label="文字色"
          />
        </Row>
        <Row title="面板底色" desc="面板、播放条、弹窗的玻璃底">
          <ColorPick
            value={s.themeSeeds.panel}
            onChange={(value) => s.setThemeSeeds({ panel: value })}
            label="面板底色"
          />
        </Row>
        <Row title="强调色" desc="进度条、按钮、当前歌词用的颜色">
          <div className="flex items-center gap-1.5">
            {SWATCHES.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`颜色 ${color}`}
                onClick={() => s.set({ accentColor: color, accentMode: 'custom' })}
                className={`h-5 w-5 rounded-full transition ${
                  s.accentColor.toLowerCase() === color && s.accentMode === 'custom'
                    ? 'ring-2 ring-ink/40 ring-offset-1'
                    : 'hover:scale-110'
                }`}
                style={{ background: color }}
              />
            ))}
            <ColorPick
              value={s.accentColor}
              onChange={(value) => s.set({ accentColor: value, accentMode: 'custom' })}
              label="自定义强调色"
            />
          </div>
        </Row>
        <Row title="壁纸雾气" desc="往右主题色压过封面、整页更统一；往左更透出封面原色" last>
          <div className="w-36">
            <Slider
              value={Math.round(s.themeTint * 100)}
              min={0}
              max={100}
              step={5}
              onChange={(value) => s.setThemeTint(value / 100)}
              label="壁纸雾气"
              format={(value) => `${value}%`}
            />
          </div>
        </Row>
      </Card>

      <Card title="我的主题" hint={s.customThemes.length ? `${s.customThemes.length} 个` : undefined}>
        {s.customThemes.length ? (
          <div className="divide-y divide-black/[0.045]">
            {s.customThemes.map((item) => {
              const active = s.themeId === item.id;
              return (
                <div key={item.id} className="flex items-center gap-2.5 px-3.5 py-2.5">
                  <span
                    className="h-7 w-12 shrink-0 rounded-lg ring-1 ring-black/[0.05]"
                    style={{
                      background: previewGradient(
                        item.seeds,
                        accentOf(item.look.accentMode, item.look.accentColor),
                      ),
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] text-ink">{item.name}</span>
                    <span className="block text-[9.5px] text-ink-faint">
                      {active ? '正在使用' : '点应用切换'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => s.useTheme(item.id)}
                    disabled={active}
                    className="rounded-full bg-[var(--accent)] px-2.5 py-1 text-[10.5px] text-white transition disabled:opacity-40"
                  >
                    应用
                  </button>
                  <button
                    type="button"
                    onClick={() => s.deleteTheme(item.id)}
                    aria-label={`删除主题 ${item.name}`}
                    className="grid h-6 w-6 place-items-center rounded-full text-ink-faint transition hover:bg-black/[0.05] hover:text-ink"
                  >
                    <CloseIcon width={12} height={12} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="px-3.5 py-3 text-[10.5px] text-ink-faint">
            还没存过自己的主题。挑一个预设、调好颜色，再点下面的「保存」。
          </p>
        )}
      </Card>

      <Card title="保存当前主题">
        <Row title="存成我的主题" desc="三颗种子色 + 强调色 + 壁纸参数一起存" last>
          <div className="flex items-center gap-1.5">
            <input
              value={draftName}
              onChange={(event) => setDraftName(event.target.value)}
              placeholder="起个名字"
              aria-label="主题名字"
              className="w-24 rounded-full border border-black/10 bg-white/70 px-2.5 py-1 text-[11px] text-ink outline-none placeholder:text-ink-faint"
            />
            <button
              type="button"
              onClick={() => {
                s.saveTheme(draftName);
                setDraftName('');
              }}
              className="rounded-full bg-[var(--accent)] px-3 py-1 text-[11px] text-white transition hover:opacity-90"
            >
              保存
            </button>
            <button
              type="button"
              onClick={() => s.resetTheme()}
              className="rounded-full border border-black/10 px-2.5 py-1 text-[11px] text-ink-soft transition hover:text-ink"
            >
              还原默认
            </button>
          </div>
        </Row>
      </Card>

      <Note>主题存在本机（localStorage）。桌面版和浏览器是两份存储，各调各的。</Note>
    </>
  );
}

function Appearance() {
  const s = useSettingsStore();
  return (
    <>
      <Card title="主题色">
        <Row title="取色方式" desc="跟随封面会自动抽取当首歌的主色">
          <Segmented
            value={s.accentMode}
            onChange={(value) => s.set({ accentMode: value })}
            options={[
              { value: 'cover' as const, label: '跟随封面' },
              { value: 'custom' as const, label: '自定义' },
            ]}
          />
        </Row>
        <Row title="固定色" desc="选了自定义之后，界面强调色一直用这个颜色" last>
          <div className="flex items-center gap-1.5">
            {SWATCHES.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`颜色 ${color}`}
                onClick={() => s.set({ accentColor: color, accentMode: 'custom' })}
                className={`h-5 w-5 rounded-full transition ${
                  s.accentColor.toLowerCase() === color && s.accentMode === 'custom'
                    ? 'ring-2 ring-ink/40 ring-offset-1'
                    : 'hover:scale-110'
                }`}
                style={{ background: color }}
              />
            ))}
            <label className="ml-0.5 grid h-5 w-5 cursor-pointer place-items-center rounded-full border border-dashed border-black/25 text-[9px] text-ink-faint">
              +
              <input
                type="color"
                value={s.accentColor}
                onChange={(event) => s.set({ accentColor: event.target.value, accentMode: 'custom' })}
                className="sr-only"
                aria-label="自定义颜色"
              />
            </label>
          </div>
        </Row>
      </Card>

      <Card title="背景壁纸">
        <Row title="强度" desc="调低后背景更淡，文字更清楚">
          <Slider
            label="壁纸强度"
            value={Math.round(s.wallpaper * 100)}
            min={25}
            max={100}
            step={5}
            onChange={(value) => s.set({ wallpaper: value / 100 })}
            format={(value) => `${value}%`}
          />
        </Row>
        <Row title="清晰度" desc="往左更柔，往右露出封面细节">
          <Slider
            label="壁纸模糊"
            value={s.wallpaperBlur}
            min={0}
            max={90}
            step={5}
            onChange={(value) => s.set({ wallpaperBlur: value })}
            format={(value) => `${value}px`}
          />
        </Row>
        <Row title="漂移动效" desc="光斑慢慢走的快慢，静止最省电">
          <Segmented
            value={s.wallpaperDrift}
            onChange={(value) => s.set({ wallpaperDrift: value })}
            options={[
              { value: 'off' as const, label: '静止' },
              { value: 'slow' as const, label: '缓慢' },
              { value: 'normal' as const, label: '正常' },
            ]}
          />
        </Row>
        <Row title="漂浮光点" desc="背景里慢慢游走的小亮点" last>
          <Toggle checked={s.sparkles} onChange={(value) => s.set({ sparkles: value })} />
        </Row>
      </Card>

      <Note>外观设置立刻生效并保存在本机，换浏览器需要重新调。</Note>
    </>
  );
}

function StagePage() {
  const s = useSettingsStore();
  return (
    <>
      <Card title="主界面">
        <Row title="封面小卡" desc="左上角那张会轻微浮动的专辑封面">
          <Toggle checked={s.stageCover} onChange={(value) => s.set({ stageCover: value })} />
        </Row>
        <Row title="播放条紧凑" desc="收起音量和收藏，只留核心控制" last>
          <Toggle checked={s.compactDock} onChange={(value) => s.set({ compactDock: value })} />
        </Row>
      </Card>
      <Card title="沉浸模式">
        <Row title="进入方式：全手动" desc="点右上角放大键或按 F 才进全屏，退出用 Esc 或左上返回" last>
          <span className="rounded-full bg-black/[0.045] px-2 py-0.5 text-[10px] text-ink-faint">
            不自动进入
          </span>
        </Row>
      </Card>
    </>
  );
}

function HomePage() {
  const s = useSettingsStore();
  return (
    <>
      <Card title="歌单卡片">
        <Row title="显示曲目数" desc="封面右下角那枚「N 首」">
          <Toggle checked={s.showPlaylistCount} onChange={(value) => s.set({ showPlaylistCount: value })} />
        </Row>
        <Row title="显示创建者" desc="卡片标题下面那行小字">
          <Toggle
            checked={s.showPlaylistCreator}
            onChange={(value) => s.set({ showPlaylistCreator: value })}
          />
        </Row>
        <Row title="歌单排序" desc="只改这边的显示顺序，不动网易云里的原顺序" last>
          <Segmented
            value={s.playlistSort}
            onChange={(value) => s.set({ playlistSort: value })}
            options={[
              { value: 'default' as const, label: '默认' },
              { value: 'count' as const, label: '按曲目' },
              { value: 'name' as const, label: '按名字' },
            ]}
          />
        </Row>
      </Card>
      <Note>歌单本身来自网易云账号，这里的开关只影响列表怎么显示。</Note>
    </>
  );
}

function Control() {
  const s = useSettingsStore();
  const sleepAt = usePlayerStore((state) => state.sleepAt);
  const setSleepTimer = usePlayerStore((state) => state.setSleepTimer);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!sleepAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [sleepAt]);

  const remain = sleepAt ? Math.max(0, sleepAt - now) : 0;

  return (
    <>
      <Card title="进度与音量">
        <Row title="快进 / 快退步长" desc="键盘 ← → 每次走多远">
          <Segmented
            value={s.seekStep}
            onChange={(value) => s.set({ seekStep: value })}
            options={[
              { value: 5, label: '5 秒' },
              { value: 10, label: '10 秒' },
              { value: 15, label: '15 秒' },
            ]}
          />
        </Row>
        <Row title="音量步长" desc="键盘 ↑ ↓ 每次调多少" last>
          <Segmented
            value={s.volumeStep}
            onChange={(value) => s.set({ volumeStep: value })}
            options={[
              { value: 2, label: '2%' },
              { value: 5, label: '5%' },
              { value: 10, label: '10%' },
            ]}
          />
        </Row>
      </Card>

      <Card title="队列">
        <Row title="清空队列二次确认" desc="点清空先变红再点一次，避免手滑" last>
          <Toggle checked={s.confirmClear} onChange={(value) => s.set({ confirmClear: value })} />
        </Row>
      </Card>

      <Card title="睡眠定时">
        <Row title="到点自动暂停" desc={sleepAt ? `还剩 ${Math.floor(remain / 60000)}:${String(Math.floor((remain % 60000) / 1000)).padStart(2, '0')}` : '关闭页面或刷新后失效'} last>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {[15, 30, 60].map((minutes) => (
              <button
                key={minutes}
                type="button"
                onClick={() => setSleepTimer(minutes)}
                className="rounded-full border border-black/10 px-2.5 py-1 text-[11px] text-ink-soft transition hover:border-black/25 hover:text-ink"
              >
                {minutes} 分
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSleepTimer(null)}
              disabled={!sleepAt}
              className="rounded-full border border-black/10 px-2.5 py-1 text-[11px] text-ink-faint transition hover:border-black/25 disabled:opacity-40"
            >
              关闭
            </button>
          </div>
        </Row>
      </Card>
    </>
  );
}

function Lyrics() {
  const s = useSettingsStore();
  const preset = usePlayerStore((state) => state.lyricPreset);
  const setPreset = usePlayerStore((state) => state.setPreset);
  const wordByWord = usePlayerStore((state) => state.wordByWord);
  const toggleWordByWord = usePlayerStore((state) => state.toggleWordByWord);
  const offset = usePlayerStore((state) => state.lyricOffset);
  const setOffset = usePlayerStore((state) => state.setLyricOffset);

  return (
    <>
      <Card title="样式">
        <div className="flex flex-col gap-1.5 p-3 sm:flex-row sm:flex-wrap">
          {PRESETS.map((item) => {
            const active = preset === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setPreset(item.id)}
                className={`flex flex-1 items-start gap-2 rounded-xl border px-3 py-2 text-left transition ${
                  active
                    ? 'border-[var(--accent)]/60 bg-[var(--accent)]/[0.07]'
                    : 'border-black/[0.08] hover:border-black/20'
                }`}
              >
                <span
                  className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                    active ? 'bg-[var(--accent)]' : 'bg-black/20'
                  }`}
                />
                <span className="min-w-0">
                  <span className="block text-[12px] text-ink">{item.name}</span>
                  <span className="block text-[10px] text-ink-faint">{item.desc}</span>
                </span>
              </button>
            );
          })}
        </div>
        {preset === 'lizi' ? (
          <div className="border-t border-black/[0.06] px-3 pb-3 pt-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-medium text-ink-soft">
                LIZI 舞台形态 <span className="text-ink-faint">· 共 {LIZI_STAGES.length} 种</span>
              </span>
              <span className="text-[10px] text-ink-faint">
                {LIZI_STAGES.find((x) => x.id === s.liziStageId)?.name ?? '粒子歌词'}
              </span>
            </div>
            <div className="grid max-h-[210px] grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-3">
              {LIZI_STAGES.map((stage) => {
                const active = s.liziStageId === stage.id;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    title={stage.desc}
                    onClick={() => s.set({ liziStageId: stage.id })}
                    className={`rounded-lg border px-2 py-1.5 text-left transition ${
                      active
                        ? 'border-[var(--accent)]/60 bg-[var(--accent)]/[0.08]'
                        : 'border-black/[0.07] hover:border-black/20 hover:bg-black/[0.02]'
                    }`}
                  >
                    <span className="block truncate text-[11px] text-ink">
                      <span className="mr-1 text-[9px] text-ink-faint">{stage.id}</span>
                      {stage.name}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-ink-faint">
              舞台随歌词与节拍实时演出；本地文件用真实频谱，在线曲目自动使用节拍律动。
            </p>
            <div className="mt-3 border-t border-black/[0.06] pt-2.5">
              <Row title="画质 · 一键切轻量" desc="卡顿就切轻量：降分辨率、降刷新、关镜头抖动">
                <Segmented
                  value={s.liziQuality}
                  onChange={(value) => s.set({ liziQuality: value })}
                  options={[
                    { value: 'full' as const, label: '高清' },
                    { value: 'lite' as const, label: '轻量' },
                  ]}
                />
              </Row>
            </div>
          </div>
        ) : null}
        <Row title="逐字亮起" desc="有逐字时间戳按字走，没有则按字数均分">
          <Toggle checked={wordByWord} onChange={toggleWordByWord} />
        </Row>
        <Row title="字号" desc="只影响歌词，不影响界面其它文字" last>
          <Slider
            label="歌词字号"
            value={Math.round(s.lyricScale * 100)}
            min={85}
            max={135}
            step={5}
            onChange={(value) => s.set({ lyricScale: value / 100 })}
            format={(value) => `${value}%`}
          />
        </Row>
      </Card>

      <Card title="动感散排" hint="只在全屏歌词、选「动感散排」时生效">
        <Row title="错落幅度" desc="每个字高低左右散开的程度，0 就是排成一条直线">
          <Slider
            label="错落幅度"
            value={s.lyricScatter}
            min={0}
            max={100}
            step={5}
            onChange={(value) => s.set({ lyricScatter: value })}
            format={(value) => `${value}%`}
          />
        </Row>
        <Row title="单字倾斜" desc="随机旋转的最大角度，0 度就是全部端正">
          <Slider
            label="单字倾斜"
            value={s.lyricTilt}
            min={0}
            max={14}
            step={1}
            onChange={(value) => s.set({ lyricTilt: value })}
            format={(value) => `${value}°`}
          />
        </Row>
        <Row title="HUD 装饰" desc="虚线框、四角括号、准星和进度刻度" last>
          <Toggle checked={s.lyricHud} onChange={(value) => s.set({ lyricHud: value })} />
        </Row>
      </Card>

      <Card title="同步">
        <Row title="歌词偏移" desc="整首歌词太早或太晚时微调" last>
          <div className="flex w-[176px] items-center gap-2 sm:w-[210px]">
            <input
              type="range"
              min={-5}
              max={5}
              step={0.1}
              value={offset}
              aria-label="歌词偏移"
              onChange={(event) => setOffset(Number(event.target.value))}
              className="min-w-0 flex-1 accent-[var(--accent)]"
            />
            <span className="numeric w-11 shrink-0 text-right text-[10.5px] text-[var(--accent-ink)]">
              {offset > 0 ? '+' : ''}
              {offset.toFixed(1)}s
            </span>
            <button
              type="button"
              onClick={() => setOffset(0)}
              className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] text-ink-faint transition hover:text-ink"
            >
              归零
            </button>
          </div>
        </Row>
      </Card>
    </>
  );
}

function General({ onReplayIntro }: { onReplayIntro: () => void }) {
  const s = useSettingsStore();
  const pushNotice = usePlayerStore((state) => state.pushNotice);
  const [confirmReset, setConfirmReset] = useState(false);

  return (
    <>
      <Card title="启动">
        <Row title="界面密度" desc="紧凑会让播放条和列表更省空间">
          <Segmented
            value={s.dense ? 'dense' : 'comfy'}
            onChange={(value) => s.set({ dense: value === 'dense' })}
            options={[
              { value: 'comfy', label: '舒适' },
              { value: 'dense', label: '紧凑' },
            ]}
          />
        </Row>
        <Row title="开启动画" desc="每个标签页启动时播放一次，精简动效下自动跳过">
          <Toggle checked={s.startupIntro} onChange={(value) => s.set({ startupIntro: value })} />
        </Row>
        <Row title="预览开启动画" desc="关闭设置并立即完整重播一次" last>
          <button
            type="button"
            onClick={onReplayIntro}
            className="rounded-full bg-black/[0.06] px-3 py-1.5 text-[11px] text-ink-soft transition hover:bg-black/[0.1] hover:text-ink"
          >
            再看一次
          </button>
        </Row>
      </Card>

      <Card title="维护">
        <Row title="恢复默认设置" desc="主题、壁纸、播放、歌词、快捷键全部回到初始值，歌单和收藏不动" last>
          <button
            type="button"
            onClick={() => {
              if (!confirmReset) {
                setConfirmReset(true);
                window.setTimeout(() => setConfirmReset(false), 4000);
                return;
              }
              s.resetAll();
              setConfirmReset(false);
              pushNotice('已恢复默认设置');
            }}
            className={`rounded-full px-3 py-1.5 text-[11px] transition ${
              confirmReset
                ? 'bg-rose-500/12 text-rose-600'
                : 'bg-black/[0.06] text-ink-soft hover:bg-black/[0.1] hover:text-ink'
            }`}
          >
            {confirmReset ? '再点一次确认' : '恢复默认'}
          </button>
        </Row>
      </Card>

      <Note>所有偏好改完就自动存在浏览器 localStorage 里，没有「保存」按钮。</Note>
    </>
  );
}

function Keys({ capturing, onCapture }: { capturing: KeyAction | null; onCapture: (action: KeyAction | null) => void }) {
  const s = useSettingsStore();
  return (
    <>
      <Card title="键盘快捷键" hint="点右侧按键直接重录">
        {KEY_LABELS.map((item, i) => {
          const combo = s.keys[item.id];
          const active = capturing === item.id;
          return (
            <Row key={item.id} title={item.name} desc={item.hint} last={i === KEY_LABELS.length - 1}>
              <button
                type="button"
                onClick={() => onCapture(active ? null : item.id)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] transition ${
                  active
                    ? 'animate-pulse border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent-ink)]'
                    : 'border-black/10 bg-white text-ink-soft hover:border-black/25 hover:text-ink'
                }`}
              >
                {active ? '按下新按键…' : prettyKey(combo)}
              </button>
            </Row>
          );
        })}
      </Card>

      <div className="mb-3 flex gap-2">
        <button
          type="button"
          onClick={() => s.resetKeys()}
          className="rounded-full bg-black/[0.06] px-3 py-1.5 text-[11px] text-ink-soft transition hover:bg-black/[0.1] hover:text-ink"
        >
          恢复默认键位
        </button>
        {capturing ? (
          <button
            type="button"
            onClick={() => onCapture(null)}
            className="rounded-full px-3 py-1.5 text-[11px] text-ink-faint transition hover:text-ink"
          >
            取消录制
          </button>
        ) : null}
      </div>

      <Note>
        录制时按 Esc 取消。别把两个动作绑到同一个键上，后者会盖掉前者；与浏览器冲突（比如 Ctrl+W）也建议换一个。
        音量固定的 ↑ ↓ 不在这里改，避免和切歌打架。
      </Note>
    </>
  );
}

function Connect({ onOpenConnect }: { onOpenConnect: () => void }) {
  const account = useAccountStore((state) => state.account);
  const sessionValid = useNeteaseStore((state) => state.sessionValid);
  const playlists = useNeteaseStore((state) => state.playlists);
  const logoutAccount = useAccountStore((state) => state.logout);
  const pushNotice = usePlayerStore((state) => state.pushNotice);

  const copy = async (text: string, tip: string) => {
    try {
      await navigator.clipboard.writeText(text);
      pushNotice(tip);
    } catch {
      pushNotice('复制失败，手动选一下吧');
    }
  };

  return (
    <>
      <Card title="在线平台">
        <div className="flex items-center gap-3 px-4 py-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-[14px] bg-[#ece7df] text-[14px] font-semibold text-ink-soft">
            {account?.avatar ? (
              <img src={account.avatar} alt="" className="h-full w-full object-cover" />
            ) : (
              account?.nickname.slice(0, 1) ?? '云'
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-medium text-ink">
              {account ? account.nickname : '未登录网易云'}
            </p>
            <p className="mt-0.5 truncate text-[10.5px] text-ink-faint">
              {account
                ? `网易云 · ID ${account.uid ?? '—'} · ${sessionValid === false ? '会话已失效' : '会话有效'} · ${playlists.length} 个歌单`
                : '扫码或手机号登录后自动同步歌单与歌词'}
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] ${
              account && sessionValid !== false
                ? 'bg-emerald-500/12 text-emerald-700'
                : 'bg-amber-500/12 text-amber-700'
            }`}
          >
            {account && sessionValid !== false ? '已连接' : '待登录'}
          </span>
        </div>
        <Row title="登录 / 重新扫码" desc="会话失效时点这里直接出二维码" last>
          <button
            type="button"
            onClick={onOpenConnect}
            className="rounded-full bg-ink px-3 py-1.5 text-[11px] text-white transition hover:opacity-90"
          >
            {account ? '重新登录' : '去登录'}
          </button>
        </Row>
      </Card>

      <Card title="本地服务">
        <Row title="网易云代理" desc="音源、歌词、歌单都走本机代理转发">
          <button
            type="button"
            onClick={() => void copy('http://127.0.0.1:5273/api/netease', '代理地址已复制')}
            className="flex items-center gap-1 rounded-full bg-black/[0.06] px-2.5 py-1 text-[10.5px] text-ink-soft transition hover:bg-black/[0.1]"
          >
            <LinkIcon width={11} height={11} />
            复制地址
          </button>
        </Row>
        <Row title="远程访问" desc="跑 start-tunnel.cmd 会得到临时公网地址" last>
          <button
            type="button"
            onClick={() => void copy('http://127.0.0.1:5273', '本机地址已复制')}
            className="flex items-center gap-1 rounded-full bg-black/[0.06] px-2.5 py-1 text-[10.5px] text-ink-soft transition hover:bg-black/[0.1]"
          >
            <ExternalIcon width={11} height={11} />
            复制本机
          </button>
        </Row>
      </Card>

      {account ? (
        <button
          type="button"
          onClick={async () => {
            logoutAccount();
            pushNotice('已退出登录');
          }}
          className="rounded-full bg-black/[0.06] px-3 py-1.5 text-[11px] text-ink-soft transition hover:bg-black/[0.1] hover:text-ink"
        >
          退出登录
        </button>
      ) : null}
    </>
  );
}

function Storage() {
  const s = useSettingsStore();
  const pushNotice = usePlayerStore((state) => state.pushNotice);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [size, setSize] = useState(0);

  useEffect(() => {
    let total = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      total += (localStorage.getItem(key) ?? '').length + key.length;
    }
    setSize(total);
  }, []);

  const exportConfig = () => {
    const payload = {
      app: 'annai',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: {
        accentMode: s.accentMode,
        accentColor: s.accentColor,
        wallpaper: s.wallpaper,
        wallpaperBlur: s.wallpaperBlur,
        wallpaperDrift: s.wallpaperDrift,
        sparkles: s.sparkles,
        dense: s.dense,
        stageCover: s.stageCover,
        showPlaylistCount: s.showPlaylistCount,
        showPlaylistCreator: s.showPlaylistCreator,
        playlistSort: s.playlistSort,
        seekStep: s.seekStep,
        volumeStep: s.volumeStep,
        compactDock: s.compactDock,
        confirmClear: s.confirmClear,
        lyricScale: s.lyricScale,
        lyricScatter: s.lyricScatter,
        lyricTilt: s.lyricTilt,
        lyricHud: s.lyricHud,
        keys: s.keys,
        notifyTrack: s.notifyTrack,
        motion: s.motion,
      },
      player: {
        volume: usePlayerStore.getState().volume,
        repeat: usePlayerStore.getState().repeat,
        shuffle: usePlayerStore.getState().shuffle,
        lyricPreset: usePlayerStore.getState().lyricPreset,
        wordByWord: usePlayerStore.getState().wordByWord,
        lyricOffset: usePlayerStore.getState().lyricOffset,
      },
      favorites: useLibraryStore.getState().favorites,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `annai-settings-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushNotice('设置已导出为 JSON');
  };

  const importConfig = async (file: File) => {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const settings = data?.settings;
      if (!settings) throw new Error('不是 ANNAI音乐 的设置文件');
      s.set({
        ...settings,
        keys: { ...useSettingsStore.getState().keys, ...(settings.keys ?? {}) },
      });
      const player = data?.player;
      if (player) {
        usePlayerStore.setState({
          volume: typeof player.volume === 'number' ? player.volume : usePlayerStore.getState().volume,
          repeat: player.repeat ?? usePlayerStore.getState().repeat,
          shuffle: typeof player.shuffle === 'boolean' ? player.shuffle : usePlayerStore.getState().shuffle,
          lyricPreset: player.lyricPreset ?? usePlayerStore.getState().lyricPreset,
          wordByWord:
            typeof player.wordByWord === 'boolean' ? player.wordByWord : usePlayerStore.getState().wordByWord,
          lyricOffset:
            typeof player.lyricOffset === 'number' ? player.lyricOffset : usePlayerStore.getState().lyricOffset,
        });
      }
      if (Array.isArray(data?.favorites)) {
        useLibraryStore.setState({ favorites: data.favorites });
      }
      pushNotice('设置已导入');
    } catch (error) {
      pushNotice(error instanceof Error ? `导入失败：${error.message}` : '导入失败');
    }
  };

  return (
    <>
      <Card title="备份">
        <Row title="导出设置" desc="主题、快捷键、歌词偏好、收藏一起打包成 JSON">
          <button
            type="button"
            onClick={exportConfig}
            className="rounded-full bg-ink px-3 py-1.5 text-[11px] text-white transition hover:opacity-90"
          >
            导出
          </button>
        </Row>
        <Row title="导入设置" desc="会覆盖当前的主题与偏好，收藏会被替换" last>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="rounded-full bg-black/[0.06] px-3 py-1.5 text-[11px] text-ink-soft transition hover:bg-black/[0.1] hover:text-ink"
          >
            选择文件
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importConfig(file);
              event.target.value = '';
            }}
          />
        </Row>
      </Card>

      <Card title="本机数据">
        <Row title="占用空间" desc="localStorage 里 annai.* 的字符总量">
          <span className="numeric text-[11px] text-ink-faint">{(size / 1024).toFixed(1)} KB</span>
        </Row>
        <Row title="清空本机数据" desc="歌单缓存、收藏、设置、登录态全部删除" last>
          <button
            type="button"
            onClick={() => {
              if (!confirmWipe) {
                setConfirmWipe(true);
                window.setTimeout(() => setConfirmWipe(false), 4000);
                return;
              }
              Object.keys(localStorage)
                .filter((key) => key.startsWith('annai.'))
                .forEach((key) => localStorage.removeItem(key));
              pushNotice('已清空，正在重新载入');
              window.setTimeout(() => window.location.reload(), 600);
            }}
            className={`rounded-full px-3 py-1.5 text-[11px] transition ${
              confirmWipe
                ? 'bg-rose-500/12 text-rose-600'
                : 'bg-black/[0.06] text-ink-soft hover:bg-black/[0.1]'
            }`}
          >
            {confirmWipe ? '再点一次确认' : '清空'}
          </button>
        </Row>
      </Card>

      <Note>导出的 JSON 不含登录 Cookie，换机器登录还是要重新扫码。</Note>
    </>
  );
}

function Desktop() {
  const notifyTrack = useSettingsStore((state) => state.notifyTrack);
  const fullscreenStyle = useSettingsStore((state) => state.fullscreenStyle);
  const alwaysOnTop = useSettingsStore((state) => state.alwaysOnTop);
  const rememberWindow = useSettingsStore((state) => state.rememberWindow);
  const set = useSettingsStore((state) => state.set);
  const pushNotice = usePlayerStore((state) => state.pushNotice);
  const [permission, setPermission] = useState<string>(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );
  const desktop = isDesktopShell();
  const chooseStyle = (value: 'borderless' | 'framed') => {
    set({ fullscreenStyle: value });
    // 已经在全屏/最大化的话，立刻换成新样式，不用再点一次
    void applyFullscreenStyle(value);
  };

  return (
    <>
      <Card title="窗口全屏方式">
        <Row
          title="全屏样式"
          desc={
            desktop
              ? '按 ⛶ 或 F11 时用哪种全屏：无边框整屏铺满，或保留标题栏的窗口最大化'
              : '只有打包后的桌面版能改窗口；网页里 ⛶ 等于浏览器 F11'
          }
        >
          <Segmented
            value={fullscreenStyle}
            onChange={(value) => chooseStyle(value)}
            options={[
              { value: 'borderless' as const, label: '无边框' },
              { value: 'framed' as const, label: '有边框' },
            ]}
          />
        </Row>
        <Row title="立即切换" desc="按当前样式切一次，再点一次退出全屏">
          <button
            type="button"
            onClick={() => {
              void (async () => {
                const next = await toggleDesktopFullscreen(fullscreenStyle);
                if (next === null) {
                  pushNotice('只有桌面版能切换窗口样式，网页里请按 F11');
                  return;
                }
                pushNotice(next ? (fullscreenStyle === 'framed' ? '已最大化（有边框）' : '已进入无边框全屏') : '已退出全屏');
              })();
            }}
            className="rounded-full border border-black/10 bg-white/70 px-3 py-1 text-[11px] text-ink-soft transition hover:bg-white"
          >
            试一下
          </button>
        </Row>
        <div className="px-4 pb-4 pt-1">
          <div className="flex items-end gap-4">
            {[
              {
                id: 'borderless' as const,
                name: '无边框全屏',
                desc: '标题栏、任务栏一起让开',
              },
              {
                id: 'framed' as const,
                name: '有边框最大化',
                desc: '保留系统标题栏和任务栏',
              },
            ].map((item) => {
              const active = fullscreenStyle === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => chooseStyle(item.id)}
                  className={`flex-1 rounded-2xl border p-2 text-left transition ${
                    active
                      ? 'border-black/25 bg-white/80 shadow-[0_10px_26px_-20px_rgba(0,0,0,0.7)]'
                      : 'border-black/8 bg-white/45 hover:bg-white/65'
                  }`}
                >
                  <span
                    className={`relative block h-12 overflow-hidden rounded-lg border ${
                      active ? 'border-black/20' : 'border-black/10'
                    } bg-[linear-gradient(135deg,#efe9df,#d9e8e0)]`}
                  >
                    {item.id === 'framed' ? (
                      <span className="absolute inset-x-0 top-0 flex h-3 items-center gap-0.5 bg-white/85 px-1">
                        <span className="h-0.5 w-0.5 rounded-full bg-black/25" />
                        <span className="h-0.5 w-0.5 rounded-full bg-black/25" />
                        <span className="h-0.5 w-0.5 rounded-full bg-black/25" />
                        <span className="ml-auto flex gap-0.5">
                          <span className="h-1 w-1 rounded-sm bg-black/20" />
                          <span className="h-1 w-1 rounded-sm bg-black/20" />
                        </span>
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-ink">
                    {item.name}
                    {active ? <CheckIcon width={10} height={10} /> : null}
                  </span>
                  <span className="mt-0.5 block text-[10px] leading-snug text-ink-faint">{item.desc}</span>
                </button>
              );
            })}
          </div>
        </div>
      </Card>

      <Card title="窗口行为">
        <Row title="窗口置顶" desc="播放时一直盖在其他窗口上面">
          <Toggle checked={alwaysOnTop} onChange={(value) => set({ alwaysOnTop: value })} />
        </Row>
        <Row title="记住窗口位置与大小" desc="下次打开回到上次的窗口位置，全屏状态也会记住" last>
          <Toggle checked={rememberWindow} onChange={(value) => set({ rememberWindow: value })} />
        </Row>
      </Card>

      <Card title="系统通知">
        <Row
          title="切歌时弹桌面通知"
          desc={
            permission === 'granted'
              ? '已授权，换歌时会显示歌名与歌手'
              : permission === 'denied'
                ? '浏览器已拒绝通知，需要到站点设置里手动打开'
                : permission === 'unsupported'
                  ? '这个环境不支持通知 API'
                  : '打开后会请求一次通知权限'
          }
          last
        >
          <Toggle
            checked={notifyTrack && permission === 'granted'}
            onChange={async (value) => {
              if (!value) {
                set({ notifyTrack: false });
                return;
              }
              if (typeof Notification === 'undefined') {
                pushNotice('当前环境不支持桌面通知');
                return;
              }
              const result = await Notification.requestPermission();
              setPermission(result);
              if (result === 'granted') {
                set({ notifyTrack: true });
                pushNotice('已开启切歌通知');
              } else {
                pushNotice('通知权限没给，浏览器地址栏那里可以改');
              }
            }}
          />
        </Row>
      </Card>

      <Card title="媒体键">
        <Row title="系统媒体控制" desc="音量键 / 耳机按键沿用浏览器的 MediaSession" last>
          <span className="flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] text-emerald-700">
            <CheckIcon width={10} height={10} />
            已接管
          </span>
        </Row>
      </Card>

      <Note>
        {desktop
          ? '窗口样式、置顶、记忆尺寸只在桌面版生效；窗口位置存在用户目录的 window-state.json 里。'
          : '这个播放器是网页应用，托盘图标、开机启动、窗口样式这类桌面能力需要打包成桌面版才能用。'}
      </Note>
    </>
  );
}

function Perf() {
  const s = useSettingsStore();
  return (
    <>
      <Card title="动效">
        <Row title="动画强度" desc="精简会关掉所有入场与漂浮动画，低配机器更稳">
          <Segmented
            value={s.motion}
            onChange={(value) => s.set({ motion: value })}
            options={[
              { value: 'full' as const, label: '完整' },
              { value: 'lite' as const, label: '精简' },
            ]}
          />
        </Row>
        <Row title="背景光点" desc="关掉能少一点绘制" last>
          <Toggle checked={s.sparkles} onChange={(value) => s.set({ sparkles: value })} />
        </Row>
      </Card>
      <Note>如果界面出现整块空白或闪烁，先把动画切到「精简」再刷新一次。</Note>
    </>
  );
}

function Modules() {
  const sessionValid = useNeteaseStore((state) => state.sessionValid);
  const playlists = useNeteaseStore((state) => state.playlists);
  return (
    <>
      <Card title="音源">
        <Row title="网易云音乐" desc="负责搜索、歌单、音源地址与歌词">
          <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] text-emerald-700">
            {sessionValid === false ? '已启用 · 会话失效' : '已启用'}
          </span>
        </Row>
        <Row title="本地代理" desc="server/netease.mjs，转发并补齐请求头" last>
          <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] text-emerald-700">
            运行中 · {playlists.length} 个歌单
          </span>
        </Row>
      </Card>
      <Card title="歌词">
        <Row title="LRC 解析" desc="支持逐行、逐字、翻译行与偏移" last>
          <span className="rounded-full bg-black/[0.06] px-2 py-0.5 text-[10px] text-ink-soft">内置</span>
        </Row>
      </Card>
      <Note>模块列表目前是只读的：音源只接了网易云，其它平台还在排队。</Note>
    </>
  );
}

function Dev() {
  const tracks = useLibraryStore((state) => state.tracks);
  const favorites = useLibraryStore((state) => state.favorites);
  const queue = usePlayerStore((state) => state.queue);
  const pushNotice = usePlayerStore((state) => state.pushNotice);

  const info = useMemo(
    () => ({
      version: 'v0.8.3-local',
      tracks: tracks.length,
      queued: queue.length,
      favorites: favorites.length,
      ua: navigator.userAgent,
      size: `${(JSON.stringify(localStorage).length / 1024).toFixed(1)} KB`,
    }),
    [tracks.length, queue.length, favorites.length],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(info, null, 2));
      pushNotice('诊断信息已复制');
    } catch {
      pushNotice('复制失败');
    }
  };

  return (
    <>
      <Card title="诊断信息">
        {[
          ['构建版本', info.version],
          ['资料库曲目', `${info.tracks} 首`],
          ['播放队列', `${info.queued} 首`],
          ['本机收藏', `${info.favorites} 首`],
          ['localStorage', info.size],
          ['User Agent', info.ua],
        ].map(([label, value], i, arr) => (
          <Row key={label} title={label} desc={label === 'User Agent' ? value.slice(0, 90) + '…' : undefined} last={i === arr.length - 1}>
            {label === 'User Agent' ? (
              <span className="text-[10px] text-ink-faint">—</span>
            ) : (
              <span className="numeric text-[11px] text-ink-faint">{value}</span>
            )}
          </Row>
        ))}
      </Card>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void copy()}
          className="rounded-full bg-ink px-3 py-1.5 text-[11px] text-white transition hover:opacity-90"
        >
          复制诊断信息
        </button>
        <button
          type="button"
          onClick={() => window.open('http://127.0.0.1:5273/api/netease/session/check', '_blank')}
          className="rounded-full bg-black/[0.06] px-3 py-1.5 text-[11px] text-ink-soft transition hover:bg-black/[0.1]"
        >
          查看会话状态
        </button>
      </div>

      <p className="mt-3 rounded-xl border border-black/[0.06] bg-black/[0.025] px-3 py-2.5 text-[10.5px] leading-relaxed text-ink-faint">
        接口都挂在 <span className="numeric">/api/netease</span> 下，改代理只需要动
        <span className="numeric"> server/netease.mjs</span>，前端不用动。
      </p>
    </>
  );
}

function Help() {
  const keys = useSettingsStore((state) => state.keys);
  const pushNotice = usePlayerStore((state) => state.pushNotice);
  const [showFaq, setShowFaq] = useState(false);

  const shortcuts: Array<[string, string]> = [
    [prettyKey(keys.toggle), '播放 / 暂停'],
    [prettyKey(keys.prev), '上一首'],
    [prettyKey(keys.next), '下一首'],
    ['↑ / ↓', '音量 ±'],
    [prettyKey(keys.back), '倒退'],
    [prettyKey(keys.forward), '快进'],
    [prettyKey(keys.immersive), '全屏歌词'],
    ['Esc', '关闭浮层'],
  ];

  return (
    <>
      <div className="mb-3.5 grid gap-2.5 sm:grid-cols-2">
        <div className="settings-card flex items-center gap-3 px-4 py-3.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white text-[var(--accent-ink)] shadow-sm">
            <SparkIcon width={17} height={17} />
          </span>
          <span className="min-w-0">
            <span className="block text-[12.5px] font-medium text-ink">版本更新</span>
            <span className="block text-[10.5px] text-ink-faint">当前 v0.8.3 · 本地构建</span>
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowFaq((value) => !value)}
          className="settings-card flex items-center gap-3 px-4 py-3.5 text-left transition hover:bg-white"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white text-ink-soft shadow-sm">
            <TextIcon width={17} height={17} />
          </span>
          <span className="min-w-0">
            <span className="block text-[12.5px] font-medium text-ink">遇到问题？</span>
            <span className="block text-[10.5px] text-ink-faint">常见毛病与自救办法</span>
          </span>
        </button>
      </div>

      {showFaq ? (
        <Card title="常见问题">
          <Row title="VIP 歌只放 30 秒" desc="登录态失效，去「连接与集成」重新扫码">
            <span className="text-[10px] text-amber-700">会话</span>
          </Row>
          <Row title="歌单少了几首" desc="网易云单次最多返回 1000 首，超出部分拿不到">
            <span className="text-[10px] text-ink-faint">接口限制</span>
          </Row>
          <Row title="界面整块空白" desc="把「性能与动效」切到精简再刷新" last>
            <span className="text-[10px] text-ink-faint">渲染</span>
          </Row>
        </Card>
      ) : null}

      <Card title="键盘快捷键">
        <div className="grid gap-x-6 gap-y-0 px-4 py-2 sm:grid-cols-2">
          {shortcuts.map(([key, name]) => (
            <div key={name} className="flex items-center justify-between gap-3 border-b border-black/[0.04] py-2 last:border-0">
              <span className="text-[11.5px] text-ink-soft">{name}</span>
              <span className="rounded-md border border-black/[0.08] bg-white px-1.5 py-0.5 text-[10px] text-ink-soft">
                {key}
              </span>
            </div>
          ))}
        </div>
      </Card>

      <Card title="版本">
        <Row title="构建" desc="本地开发构建，改动即时生效">
          <span className="numeric text-[10.5px] text-ink-faint">v0.8.3 · main</span>
        </Row>
        <Row title="反馈渠道" desc="QQ 自助交流群">
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText('372521584');
                pushNotice('群号已复制：372521584');
              } catch {
                pushNotice('复制失败');
              }
            }}
            className="numeric rounded-full bg-black/[0.06] px-2.5 py-1 text-[10.5px] text-ink-soft transition hover:bg-black/[0.1]"
          >
            372521584
          </button>
        </Row>
        <Row title="项目" desc="自己改功能从这里开始" last>
          <span className="text-[10.5px] font-medium text-ink-faint">ANNAI</span>
        </Row>
      </Card>
    </>
  );
}