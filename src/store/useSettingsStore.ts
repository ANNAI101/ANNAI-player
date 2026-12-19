import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_THEME_ID,
  THEME_PRESETS,
  findPreset,
  newThemeId,
  type ThemePreset,
  type ThemeSeeds,
} from '../services/themes';

/** 老版本把设置状态直接摊平存在 localStorage 里，persist 认不出来就整份丢掉了，
 *  这里在读取前补一层 { state, version }，让之前调好的外观 / 全屏样式能继续生效 */
try {
  const raw = window.localStorage.getItem('annai.settings.v1');
  if (raw) {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !('state' in parsed)) {
      window.localStorage.setItem(
        'annai.settings.v1',
        JSON.stringify({ state: parsed, version: 1 }),
      );
    }
  }
} catch {
  /* 存的东西是坏的就算了，走默认值 */
}

/** 可自定义的快捷键动作 */
export type KeyAction = 'toggle' | 'prev' | 'next' | 'back' | 'forward' | 'immersive';

export type KeyMap = Record<KeyAction, string>;

export const DEFAULT_KEYS: KeyMap = {
  toggle: 'Space',
  prev: 'shift+ArrowLeft',
  next: 'shift+ArrowRight',
  back: 'ArrowLeft',
  forward: 'ArrowRight',
  immersive: 'KeyF',
};

export const KEY_LABELS: Array<{ id: KeyAction; name: string; hint: string }> = [
  { id: 'toggle', name: '播放 / 暂停', hint: '最常用的一键' },
  { id: 'prev', name: '上一首', hint: '切歌不看鼠标' },
  { id: 'next', name: '下一首', hint: '切歌不看鼠标' },
  { id: 'back', name: '倒退', hint: '按设置的步长回退' },
  { id: 'forward', name: '快进', hint: '按设置的步长前进' },
  { id: 'immersive', name: '全屏歌词', hint: '进出沉浸模式' },
];

/** 把键盘事件变成 "shift+ArrowLeft" 这样的组合串 */
export function comboOf(event: KeyboardEvent): string {
  const parts: string[] = [];
  if (event.ctrlKey) parts.push('ctrl');
  if (event.altKey) parts.push('alt');
  if (event.shiftKey) parts.push('shift');
  parts.push(event.code);
  return parts.join('+');
}

/** 事件是否命中某一组快捷键 */
export function matchCombo(combo: string, event: KeyboardEvent): boolean {
  return comboOf(event) === combo;
}

/** 展示用的按键文案 */
export function prettyKey(combo: string): string {
  return combo
    .split('+')
    .map((part) => {
      if (part === 'ctrl') return 'Ctrl';
      if (part === 'alt') return 'Alt';
      if (part === 'shift') return 'Shift';
      if (part === 'Space') return 'Space';
      if (part === 'Escape') return 'Esc';
      if (part.startsWith('Key')) return part.slice(3);
      if (part.startsWith('Digit')) return part.slice(5);
      if (part === 'ArrowLeft') return '←';
      if (part === 'ArrowRight') return '→';
      if (part === 'ArrowUp') return '↑';
      if (part === 'ArrowDown') return '↓';
      return part;
    })
    .join(' + ');
}

/** 在线音质：标准 / 较高 / 极高（超清） */
export type AudioQuality = 'standard' | 'higher' | 'exhigh';

export const QUALITY_LABEL: Record<AudioQuality, string> = {
  standard: '标准',
  higher: '较高',
  exhigh: '极高',
};

/** 音质对应的码率，交给本地代理去要对应档位的播放地址 */
export const QUALITY_BR: Record<AudioQuality, number> = {
  standard: 128000,
  higher: 192000,
  exhigh: 320000,
};

export interface SettingsState {
  /* 外观 */
  accentMode: 'cover' | 'custom';
  accentColor: string;
  wallpaper: number;
  /** 壁纸模糊半径（px） */
  wallpaperBlur: number;
  /** 壁纸漂移速度 */
  wallpaperDrift: 'off' | 'slow' | 'normal';
  sparkles: boolean;
  dense: boolean;

  /* 播放页 */
  stageCover: boolean;
  /** 全屏样式：经典（大歌词居中）/ 样式二（封面 + 歌词 + 底部通栏播放条） */
  immersiveLayout: 'classic' | 'recital';

  /* 主页与歌单 */
  showPlaylistCount: boolean;
  showPlaylistCreator: boolean;
  playlistSort: 'default' | 'count' | 'name';

  /* 播放控制 */
  seekStep: number;
  volumeStep: number;
  compactDock: boolean;
  confirmClear: boolean;
  /** 在线曲目音质 */
  quality: AudioQuality;

  /* 歌词 */
  lyricScale: number;
  /** 动感散排：字符错落幅度 0–100 */
  lyricScatter: number;
  /** 动感散排：单字倾斜上限（度） */
  lyricTilt: number;
  /** 动感散排：HUD 装饰 */
  lyricHud: boolean;
  /** LIZI 粒子舞台：当前选中的舞台 id */
  liziStageId: string;
  /** LIZI 舞台画质：完整（2x DPR / 满频）/ 轻量（1x DPR / 降频 / 关抖动） */
  liziQuality: 'full' | 'lite';

  /* 通用 */
  /** 冷启动品牌片头，每个标签页最多自动播放一次 */
  startupIntro: boolean;
  /* 全屏（沉浸）一律手动开关，不再有自动进入的选项 */

  /* 快捷操作 */
  keys: KeyMap;

  /* 桌面 */
  notifyTrack: boolean;

  /** 桌面壳全屏方式：无边框全屏 / 有边框窗口最大化 */
  fullscreenStyle: 'borderless' | 'framed';
  /** 桌面窗口置顶 */
  alwaysOnTop: boolean;
  /** 记住窗口位置与大小 */
  rememberWindow: boolean;

  /* 性能与动效 */
  motion: 'full' | 'lite';

  /* 主题：三颗种子色挂在最外层壳子上，整页跟着变 */
  themeId: string;
  themeName: string;
  themeSeeds: ThemeSeeds;
  /** 壁纸雾气：主题色盖在封面上的浓度 */
  themeTint: number;
  /** 自己保存的主题，按保存顺序排列 */
  customThemes: ThemePreset[];

  set: (patch: Partial<SettingsState>) => void;
  setKey: (action: KeyAction, combo: string) => void;
  resetKeys: () => void;
  resetAll: () => void;

  /* 主题操作 */
  useTheme: (id: string) => void;
  setThemeSeeds: (patch: Partial<ThemeSeeds>) => void;
  setThemeTint: (value: number) => void;
  saveTheme: (name: string) => void;
  deleteTheme: (id: string) => void;
  resetTheme: () => void;
}

export const DEFAULTS = {
  accentMode: 'cover' as const,
  accentColor: '#c8553d',
  wallpaper: 1,
  wallpaperBlur: 58,
  wallpaperDrift: 'normal' as 'off' | 'slow' | 'normal',
  sparkles: true,
  dense: false,
  stageCover: true,
  immersiveLayout: 'recital' as 'classic' | 'recital',
  showPlaylistCount: true,
  showPlaylistCreator: true,
  playlistSort: 'default' as 'default' | 'count' | 'name',
  seekStep: 5,
  volumeStep: 5,
  compactDock: false,
  confirmClear: true,
  quality: 'exhigh' as AudioQuality,
  lyricScale: 1,
  lyricScatter: 55,
  lyricTilt: 6,
  lyricHud: true,
  liziStageId: '688',
  liziQuality: 'full' as 'full' | 'lite',
  startupIntro: true,
  keys: DEFAULT_KEYS,
  notifyTrack: false,
  fullscreenStyle: 'borderless' as 'borderless' | 'framed',
  alwaysOnTop: false,
  rememberWindow: true,
  motion: 'full' as 'full' | 'lite',
  themeId: DEFAULT_THEME_ID,
  themeName: THEME_PRESETS[0].name,
  themeSeeds: THEME_PRESETS[0].seeds,
  themeTint: THEME_PRESETS[0].look.tint,
  customThemes: [] as ThemePreset[],
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      ...DEFAULTS,
      wallpaper: DEFAULTS.wallpaper,

      set(patch) {
        set(patch);
      },

      setKey(action, combo) {
        set({ keys: { ...get().keys, [action]: combo } });
      },

      resetKeys() {
        set({ keys: { ...DEFAULT_KEYS } });
      },

      resetAll() {
        set({ ...DEFAULTS, keys: { ...DEFAULT_KEYS }, themeSeeds: { ...DEFAULTS.themeSeeds } });
      },

      /* ---- 主题 ---- */

      useTheme(id) {
        const current = get();
        const found = findPreset(id) ?? current.customThemes.find((item) => item.id === id);
        if (!found) return;
        set({
          themeId: found.id,
          themeName: found.name,
          themeSeeds: { ...found.seeds },
          themeTint: found.look.tint,
          // 主题自带一整套外观参数，一次性换掉，避免「换了底色但壁纸还是上一个」
          accentMode: found.look.accentMode,
          accentColor: found.look.accentColor,
          wallpaper: found.look.wallpaper,
          wallpaperBlur: found.look.wallpaperBlur,
          wallpaperDrift: found.look.wallpaperDrift,
          sparkles: found.look.sparkles,
        });
      },

      setThemeSeeds(patch) {
        set({ themeSeeds: { ...get().themeSeeds, ...patch } });
      },

      setThemeTint(value) {
        set({ themeTint: Math.min(1, Math.max(0, value)) });
      },

      saveTheme(name) {
        const current = get();
        const label = name.trim() || `我的主题 ${current.customThemes.length + 1}`;
        const preset: ThemePreset = {
          id: newThemeId(),
          name: label,
          hint: '自定义',
          seeds: { ...current.themeSeeds },
          look: {
            accentMode: current.accentMode,
            accentColor: current.accentColor,
            wallpaper: current.wallpaper,
            wallpaperBlur: current.wallpaperBlur,
            wallpaperDrift: current.wallpaperDrift,
            sparkles: current.sparkles,
            tint: current.themeTint,
          },
        };
        set({
          customThemes: [...current.customThemes, preset],
          themeId: preset.id,
          themeName: preset.name,
        });
      },

      deleteTheme(id) {
        const current = get();
        set({ customThemes: current.customThemes.filter((item) => item.id !== id) });
        if (current.themeId === id) {
          const base = findPreset(DEFAULT_THEME_ID) ?? THEME_PRESETS[0];
          set({
            themeId: base.id,
            themeName: base.name,
            themeSeeds: { ...base.seeds },
            themeTint: base.look.tint,
          });
        }
      },

      resetTheme() {
        get().useTheme((findPreset(DEFAULT_THEME_ID) ?? THEME_PRESETS[0]).id);
      },
    }),
    {
      name: 'annai.settings.v1',
      version: 4,
      migrate: (persistedState, version) => {
        const state = persistedState as Partial<SettingsState>;
        // 全屏默认切换到用户指定的 #688「放心」，已有用户也仅迁移一次
        return {
          ...DEFAULTS,
          ...state,
          ...(version < 2 ? { liziStageId: '688' } : {}),
        };
      },
      partialize: (state) => ({
        accentMode: state.accentMode,
        accentColor: state.accentColor,
        wallpaper: state.wallpaper,
        wallpaperBlur: state.wallpaperBlur,
        wallpaperDrift: state.wallpaperDrift,
        sparkles: state.sparkles,
        dense: state.dense,
        stageCover: state.stageCover,
        immersiveLayout: state.immersiveLayout,
        showPlaylistCount: state.showPlaylistCount,
        showPlaylistCreator: state.showPlaylistCreator,
        playlistSort: state.playlistSort,
        seekStep: state.seekStep,
        volumeStep: state.volumeStep,
        compactDock: state.compactDock,
        confirmClear: state.confirmClear,
        quality: state.quality,
        lyricScale: state.lyricScale,
        lyricScatter: state.lyricScatter,
        lyricTilt: state.lyricTilt,
        lyricHud: state.lyricHud,
        liziStageId: state.liziStageId,
        liziQuality: state.liziQuality,
        startupIntro: state.startupIntro,
        keys: state.keys,
        notifyTrack: state.notifyTrack,
        fullscreenStyle: state.fullscreenStyle,
        alwaysOnTop: state.alwaysOnTop,
        rememberWindow: state.rememberWindow,
        motion: state.motion,
        themeId: state.themeId,
        themeName: state.themeName,
        themeSeeds: state.themeSeeds,
        themeTint: state.themeTint,
        customThemes: state.customThemes,
      }),
    },
  ),
);