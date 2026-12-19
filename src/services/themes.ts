import type { CSSProperties } from 'react';

/**
 * 主题：用「背景底色 + 文字色 + 面板底色」三颗种子色，推出一整页的色板。
 *
 * 推出来的值全部落成 CSS 变量挂在最外层壳子上，index.css 里的面板、播放条、
 * 壁纸底都读这些变量，所以换主题是整页一起变色，而不是只换个强调色。
 * 变量都带 fallback，等于原版外观，没设过主题的老用户看起来不会变。
 */

/** 主题的三颗种子色（都是 #rrggbb，才能直接喂给取色器） */
export interface ThemeSeeds {
  /** 壁纸底 / 页面底色 */
  veil: string;
  /** 正文字色 */
  ink: string;
  /** 面板底色（面板会用它的半透明版本） */
  panel: string;
}

/** 由种子色推出来的完整色板 */
export interface ThemeTokens {
  veil: string;
  ink: string;
  inkSoft: string;
  inkFaint: string;
  panelA: string;
  panelB: string;
  panelLine: string;
  dockA: string;
  dockB: string;
  dockLine: string;
}

/** 主题顺带决定的「外观」参数，应用主题时一起写进设置 */
export interface ThemeLook {
  accentMode: 'cover' | 'custom';
  accentColor: string;
  wallpaper: number;
  wallpaperBlur: number;
  wallpaperDrift: 'off' | 'slow' | 'normal';
  sparkles: boolean;
  /** 壁纸上盖的一层底色雾气，0 = 原样，越大主题色越明显 */
  tint: number;
}

export interface ThemePreset {
  id: string;
  name: string;
  /** 一句话说明，选主题时看一眼就知道冷暖 */
  hint: string;
  seeds: ThemeSeeds;
  look: ThemeLook;
}

const BASE_LOOK: ThemeLook = {
  accentMode: 'custom',
  accentColor: '#c8553d',
  wallpaper: 1,
  wallpaperBlur: 58,
  wallpaperDrift: 'normal',
  sparkles: true,
  tint: 0,
};

/** 种子色 → 完整色板：文字用墨色往底色里调，面板按不同透明度出四层 */
export function buildTokens(seeds: ThemeSeeds): ThemeTokens {
  const { veil, ink, panel } = seeds;
  return {
    veil,
    ink,
    inkSoft: `color-mix(in srgb, ${ink} 66%, ${veil})`,
    inkFaint: `color-mix(in srgb, ${ink} 42%, ${veil})`,
    panelA: `color-mix(in srgb, ${panel} 86%, transparent)`,
    panelB: `color-mix(in srgb, ${panel} 70%, transparent)`,
    panelLine: `color-mix(in srgb, ${panel} 92%, transparent)`,
    dockA: `color-mix(in srgb, ${panel} 94%, transparent)`,
    dockB: `color-mix(in srgb, ${panel} 82%, transparent)`,
    dockLine: `color-mix(in srgb, ${panel} 96%, transparent)`,
  };
}

/** 内置主题：全部是浅色系，只换冷暖与色相，保证任何一页都不会出现读不清的字 */
export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'original',
    name: '原生暖白',
    hint: '原来的样子，强调色跟着封面走',
    seeds: { veil: '#f4f1ec', ink: '#1d1a16', panel: '#ffffff' },
    look: { ...BASE_LOOK, accentMode: 'cover', accentColor: '#c8553d' },
  },
  {
    id: 'cream',
    name: '奶油',
    hint: '暖黄底 + 焦糖强调，像旧唱片封套',
    seeds: { veil: '#f8eeda', ink: '#221b12', panel: '#fff7e6' },
    look: { ...BASE_LOOK, accentColor: '#b3703f', wallpaper: 0.95, wallpaperBlur: 54, tint: 0.42 },
  },
  {
    id: 'sakura',
    name: '樱花',
    hint: '粉调薄雾，配二次元封面最合拍',
    seeds: { veil: '#fbe6ef', ink: '#241a20', panel: '#fff2f7' },
    look: { ...BASE_LOOK, accentColor: '#d4638c', wallpaperDrift: 'slow', tint: 0.55 },
  },
  {
    id: 'mint',
    name: '薄荷',
    hint: '清透的青绿，安静又提神',
    seeds: { veil: '#e5f4ed', ink: '#16211e', panel: '#f2fbf7' },
    look: { ...BASE_LOOK, accentColor: '#2f9d8b', wallpaperBlur: 62, tint: 0.52 },
  },
  {
    id: 'lilac',
    name: '雾紫',
    hint: '浅浅的薰衣草，夜里看着不刺眼',
    seeds: { veil: '#ece8fa', ink: '#1c1a27', panel: '#f7f4ff' },
    look: { ...BASE_LOOK, accentColor: '#7a68d4', wallpaperDrift: 'slow', tint: 0.55 },
  },
  {
    id: 'sunset',
    name: '落日',
    hint: '橘调暖光，适合人声、民谣',
    seeds: { veil: '#fce8db', ink: '#241a12', panel: '#fff4ec' },
    look: { ...BASE_LOOK, accentColor: '#e0703a', wallpaperBlur: 50, tint: 0.5 },
  },
  {
    id: 'ocean',
    name: '海盐',
    hint: '冷蓝灰，听电子和说唱更冷一点',
    seeds: { veil: '#e4eefa', ink: '#161f2a', panel: '#f1f8ff' },
    look: { ...BASE_LOOK, accentColor: '#2f7fbf', wallpaper: 1, wallpaperBlur: 60, tint: 0.55 },
  },
  {
    id: 'mono',
    name: '极简灰',
    hint: '几乎无色相，专心听歌',
    seeds: { veil: '#eeeef0', ink: '#17171a', panel: '#fbfbfb' },
    look: {
      ...BASE_LOOK,
      accentColor: '#55555c',
      wallpaper: 0.7,
      wallpaperBlur: 70,
      wallpaperDrift: 'off',
      sparkles: false,
      tint: 0.6,
    },
  },
];

export const DEFAULT_THEME_ID = 'original';

export function findPreset(id: string): ThemePreset | null {
  return THEME_PRESETS.find((item) => item.id === id) ?? null;
}

/** 完整色板 → 挂在壳子上的 CSS 变量 */
export function themeStyle(tokens: ThemeTokens): CSSProperties {
  return {
    '--color-veil': tokens.veil,
    '--color-ink': tokens.ink,
    '--color-ink-soft': tokens.inkSoft,
    '--color-ink-faint': tokens.inkFaint,
    '--panel-a': tokens.panelA,
    '--panel-b': tokens.panelB,
    '--panel-line': tokens.panelLine,
    '--dock-a': tokens.dockA,
    '--dock-b': tokens.dockB,
    '--dock-line': tokens.dockLine,
  } as CSSProperties;
}

/** 主题卡片的预览条：底色 → 面板色 → 强调色 → 文字色 */
export function previewGradient(seeds: ThemeSeeds, accent: string): string {
  return `linear-gradient(100deg, ${seeds.veil} 0%, ${seeds.panel} 40%, ${accent} 68%, ${seeds.ink} 100%)`;
}

/** 生成一个不撞车的自定义主题 id */
export function newThemeId(): string {
  return `custom-${Date.now().toString(36)}`;
}
